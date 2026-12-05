# Repository cleanup plan

## 1. Remove redundant files in a small PR

| Candidate | Verification before removal |
| --- | --- |
| `infrastructure/terraform/ecs.tf.bak`, `ecs.tf.bak2` through `ecs.tf.bak5`, and `eventbridge.tf.bak` | The active Terraform configuration uses the corresponding `.tf` files. No tracked filename references were found. Confirm the copies have no unique recovery notes. Terraform-path changes trigger the legacy ECS workflow, so check its state first. |
| `app/artifacts/logo_ex.png` and `app/artifacts/logo_old_2.png` | No tracked filename references were found outside notebooks. Confirm neither URL is used externally, since FastAPI serves that directory under `/static`. Keep the active `logo.png` and `web/public/icon.png`. |

Check the diff, add narrowly scoped ignore rules where a tool regenerates backups, and require the web CI checks to pass.

## 2. Consolidate historical docs and manual tooling

- Fold still-relevant cutover and recovery instructions into [DOMAIN_CUTOVER.md](DOMAIN_CUTOVER.md). Then review `EC2_MIGRATION_QUICKSTART.md`, `ECS_MIGRATION_GUIDE.md`, `ECS_MIGRATION_SUMMARY.md`, `MIGRATION_CHECKLIST.md`, and `MIGRATION_COMPLETE.md` for deletion. Update inbound links in the same PR.
- Review `data/tickers_core_backup.csv` and `data/tickers_expanded_20250925_205046.csv` as generated data. The expansion script writes the backup CSV, so handle its output path or ignore rule alongside removal. Preserve the canonical `data/tickers_core.csv` while seeding depends on it.
- Check `explore_yfinance_fields.py` and the overlapping stock-price notebooks in `notebooks/` for unique examples. Retain the reproducible workflows and remove superseded experiments.
- Review `app/scripts/add_*_column.py`, `app/scripts/add_*_table.py`, and other one-off schema scripts against the actual recovery schema. Keep Alembic revisions and any script still required to restore a backup.

## 3. Retire the legacy runtime after confirming dependencies

1. Verify Vercel serves the production domain. Check the actual AWS state for EC2, ECS, EventBridge, and scheduled email jobs. The repository still contains an ECS workflow with push and manual deployment triggers.
2. Confirm a restorable legacy PostgreSQL backup and record a known-good commit or existing release tag. Inventory any functionality still needed from Python, especially the Reddit/linking pipeline and account, watchlist, and digest migration. Preserve the relevant code, migrations, and tests for features with pending decisions.
3. Once the AWS jobs are retired, disable their deploy workflow before deleting its inputs. Keep Terraform while it is still needed to manage or decommission resources. Remove legacy components in separate PRs after their final consumer is gone. Candidates include the AWS workflow, Terraform and deploy scripts, root Dockerfiles and Compose tooling, and the Python app and jobs with their associated dependencies and tests.
4. Before merging each runtime removal, confirm web CI is green and smoke-test the homepage, browse and ticker pages against approved test data. Where collectors are enabled, check source coverage and successful job status using a deployment with the expected database access.

Keep `web/`, its SQL migrations and configuration, and the web CI workflow. The audit covers tracked repository files. Live Vercel and AWS settings, external callers, and backup recoverability require separate verification.
