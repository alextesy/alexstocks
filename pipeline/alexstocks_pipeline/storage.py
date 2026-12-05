"""SQLAlchemy Core persistence against the existing Neon schema."""
from typing import Callable
from uuid import uuid4

from sqlalchemy import (
    Column, DateTime, Integer, MetaData, Table, Text, create_engine,
    func, literal_column, or_, select, update,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID, insert
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from .models import SourceEvent, normalize_batch

metadata = MetaData(schema="intelligence")
events = Table(
    "events", metadata,
    Column("source", Text, primary_key=True),
    Column("external_id", Text, primary_key=True),
    Column("canonical_url", Text, nullable=False),
    Column("published_at", DateTime(timezone=True), nullable=False),
    Column("ingested_at", DateTime(timezone=True), nullable=False),
    Column("title", Text, nullable=False),
    Column("symbols", ARRAY(Text), nullable=False),
    Column("metadata", JSONB, nullable=False),
)
status = Table(
    "source_status", metadata,
    Column("source", Text, primary_key=True),
    Column("lease_token", UUID(as_uuid=True)),
    Column("lease_until", DateTime(timezone=True)),
    Column("last_attempt_at", DateTime(timezone=True)),
    Column("last_success_at", DateTime(timezone=True)),
    Column("last_count", Integer),
    Column("last_error", Text),
)


def database_url(dsn: str):
    if dsn.startswith("postgres://"):
        dsn = "postgresql://" + dsn.removeprefix("postgres://")
    url = make_url(dsn)
    if url.drivername not in {"postgresql", "postgresql+psycopg"}:
        raise ValueError("PostgreSQL with psycopg is required")
    return url.set(drivername="postgresql+psycopg")


def claim_statement(provider, token):
    statement = insert(status).values(
        source=provider, lease_token=token,
        lease_until=func.now() + literal_column("interval '10 minutes'"),
        last_attempt_at=func.now(),
    )
    return statement.on_conflict_do_update(
        index_elements=[status.c.source],
        set_={
            "lease_token": statement.excluded.lease_token,
            "lease_until": statement.excluded.lease_until,
            "last_attempt_at": func.now(),
        },
        where=or_(status.c.lease_until.is_(None), status.c.lease_until < func.now()),
    ).returning(status.c.source)


def event_upsert_statement():
    statement = insert(events)
    return statement.on_conflict_do_update(
        index_elements=[events.c.source, events.c.external_id],
        set_={
            "title": statement.excluded.title,
            "canonical_url": statement.excluded.canonical_url,
            "published_at": statement.excluded.published_at,
            "symbols": literal_column(
                "ARRAY(SELECT DISTINCT unnest(intelligence.events.symbols || excluded.symbols))"
            ),
            "metadata": statement.excluded.metadata,
        },
    )


def ingest(dsn: str, provider: str, collect: Callable[[str], list[SourceEvent]]) -> tuple[str, int]:
    engine = create_engine(database_url(dsn), poolclass=NullPool,
                           connect_args={"connect_timeout": 15})
    token = uuid4()
    owns_lease = (status.c.source == provider) & (status.c.lease_token == token)
    try:
        with engine.begin() as db:
            claimed = db.execute(claim_statement(provider, token)).first()
        if claimed is None:
            return "busy", 0
        try:
            batch = normalize_batch(collect(provider), provider)
            with engine.begin() as db:
                owned = db.execute(
                    select(status.c.source)
                    .where(owns_lease, status.c.lease_until > func.now())
                    .with_for_update()
                ).first()
                if owned is None:
                    return "lease-expired", 0
                if batch:
                    db.execute(event_upsert_statement(), [
                        {"source": e.source, "external_id": e.external_id,
                         "canonical_url": e.canonical_url, "published_at": e.published_at,
                         "title": e.title, "symbols": list(e.symbols),
                         "metadata": dict(e.metadata)}
                        for e in batch
                    ])
                db.execute(update(status).where(owns_lease).values(
                    lease_token=None, lease_until=None, last_success_at=func.now(),
                    last_count=len(batch), last_error=None,
                ))
            return "ok", len(batch)
        except Exception:
            with engine.begin() as db:
                db.execute(update(status).where(owns_lease).values(
                    lease_token=None, lease_until=None, last_error="python source ingestion failed",
                ))
            raise
    finally:
        engine.dispose()
