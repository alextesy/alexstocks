import argparse
import os
from .models import normalize_batch
from .sources import collect, PROVIDERS
from .storage import ingest

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sources", required=True, help="Comma-separated approved sources")
    parser.add_argument("--write", action="store_true", help="Write to configured Neon database")
    args = parser.parse_args()
    sources = list(dict.fromkeys(x.strip() for x in args.sources.split(",") if x.strip()))
    if not sources or any(x not in PROVIDERS for x in sources):
        parser.error("unsupported source")
    dsn = os.environ.get("DATABASE_URL", "")
    if args.write and not dsn:
        parser.error("DATABASE_URL required for writes")
    failed = False
    for source in sources:
        try:
            if args.write:
                state, count = ingest(dsn, source, collect)
            else:
                state, count = "dry-run", len(normalize_batch(collect(source), source))
            print(f"{source}: {state}; records={count}", flush=True)
            failed |= state not in {"ok", "dry-run"}
        except Exception as exc:
            print(f"{source}: failed ({type(exc).__name__})", flush=True)
            failed = True
    return int(failed)

if __name__ == "__main__":
    raise SystemExit(main())
