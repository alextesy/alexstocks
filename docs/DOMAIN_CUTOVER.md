# Production domain cutover

Canonical URL: https://alexstocks.com. Redirect https://www.alexstocks.com to the apex. Keep GoDaddy as registrar; keep existing authoritative DNS provider and nameservers unless explicitly approved otherwise.

## Before cutover
- Deploy the new Vercel project on its generated domain first. Verify production database, successful scheduled and manual ingestion, monitoring, and backfill. Do not depend on public-domain cutover to start ingestion.
- Ensure user-facing functionality is ready; do not replace an existing live site with synthetic data. Verify OAuth, alerts, API compatibility and privacy routes where applicable.
- Inventory current authoritative DNS and export/snapshot records, including old apex and www targets, TTLs, MX, TXT, CAA and other subdomains. Preserve unrelated records. Lower web-record TTL in advance if supported.
- Add apex and www to the new Vercel project; complete any requested TXT verification. Record exact project-assigned DNS values. No hardcoded generic Vercel addresses.

## Cutover
- Update only conflicting web records: apex A (or provider-supported equivalent) and www CNAME to the values shown by Vercel. Remove stale conflicting web A/AAAA/CNAME records only after checking dependencies. Do not change MX, SPF, DKIM, DMARC or unrelated TXT records.
- If GoDaddy is not the authoritative DNS provider, update records at the actual provider instead.
- Set apex as canonical and www as redirect in Vercel. Verify valid HTTPS and expected redirect, live content and API, OAuth callback registration and cookie settings, analytics, and links in notifications.
- Check DNS from multiple resolvers and Vercel domain status. Keep the prior environment intact during verification. Prevent duplicated ingestion if both environments use shared resources.

## Rollback
Restore the recorded prior web DNS targets if critical user-facing functionality fails and prior hosting is still operational. Preserve the new database and collection jobs; do not destroy accumulated data. Restore TTL after stability. No AWS decommissioning or registrar transfer without explicit approval.

## References
- https://vercel.com/docs/domains/working-with-domains/add-a-domain
- https://vercel.com/docs/domains/troubleshooting
- https://www.godaddy.com/help/manage-dns-records-680

Status: planned only; neither Vercel nor DNS changes have been executed.
