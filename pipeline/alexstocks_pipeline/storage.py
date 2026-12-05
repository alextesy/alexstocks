"""Shared Neon schema, provider leases and atomic idempotent writes."""
from uuid import uuid4
from typing import Callable
from .models import SourceEvent, normalize_batch

def ingest(dsn: str, provider: str, collect: Callable[[str], list[SourceEvent]]) -> tuple[str, int]:
    import psycopg
    from psycopg.types.json import Jsonb
    token = uuid4()
    with psycopg.connect(dsn, connect_timeout=15) as db:
        with db.transaction():
            row = db.execute("""
              INSERT INTO intelligence.source_status(source,lease_token,lease_until,last_attempt_at)
              VALUES (%s,%s,now()+interval '10 minutes',now())
              ON CONFLICT(source) DO UPDATE SET lease_token=excluded.lease_token,
                lease_until=excluded.lease_until,last_attempt_at=now()
              WHERE intelligence.source_status.lease_until IS NULL OR intelligence.source_status.lease_until < now()
              RETURNING source
            """, (provider, token)).fetchone()
        if row is None:
            return "busy", 0
        try:
            batch = normalize_batch(collect(provider), provider)
            with db.transaction():
                owned = db.execute("""
                    SELECT source FROM intelligence.source_status WHERE source=%s AND lease_token=%s AND lease_until>now() FOR UPDATE
                """, (provider, token)).fetchone()
                if owned is None:
                    return "lease-expired", 0
                with db.cursor() as cursor:
                    cursor.executemany("""
                      INSERT INTO intelligence.events(source,external_id,canonical_url,published_at,title,symbols,metadata)
                      VALUES (%s,%s,%s,%s,%s,%s,%s)
                      ON CONFLICT(source,external_id) DO UPDATE SET
                        title=excluded.title,canonical_url=excluded.canonical_url,published_at=excluded.published_at,
                        symbols=ARRAY(SELECT DISTINCT unnest(intelligence.events.symbols||excluded.symbols)),
                        metadata=excluded.metadata
                    """, [(e.source,e.external_id,e.canonical_url,e.published_at,e.title,list(e.symbols),Jsonb(dict(e.metadata))) for e in batch])
                db.execute("""
                    UPDATE intelligence.source_status SET lease_token=NULL,lease_until=NULL,last_success_at=now(),last_count=%s,last_error=NULL
                    WHERE source=%s AND lease_token=%s
                """, (len(batch), provider, token))
            return "ok", len(batch)
        except Exception:
            with db.transaction():
                db.execute("""
                  UPDATE intelligence.source_status SET lease_token=NULL,lease_until=NULL,last_error='python source ingestion failed'
                  WHERE source=%s AND lease_token=%s
                """, (provider, token))
            raise
