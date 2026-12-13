# Assets and Academy targeted release — 13 December 2026

## Locations
- Review: https://staging.kinshasachristianschool.org/assets/
- Live Assets: https://kinshasachristianschool.org/kcs_orbit_sentinel/
- The application uses the school website path; old Assets URLs redirect to it. No new subdomain is required.
- Existing Attendance Sentinel remains a separate application and is not deployed by this release.

## Identity and scope
Assets uses verified Nexus identities, current workspace permissions and ecosystem blocking. It has no separate school password store. Delegated credentials are audience-restricted and only an encrypted HTTP-only session cookie reaches the Assets browser. The application uses a dedicated database, runtime role, upload volume, integration keys and PWA scope. Production starts without staging DEMO records.

Academy tickets and sessions are stored as hashes in Nexus PostgreSQL. Tickets remain single-use. Existing permissions, blocked-account checks, credential invalidation and expiry remain authoritative. Staff leadership does not require a teacher profile. A stale role hint may retry only the launch step with the source-authorized default. Invalid sessions return to sign-in; readiness verifies actual durable tables.

## Validation
- Academy: 12 real HTTP email/code fixture sign-ins; 15 context/readiness/session-recovery checks.
- Nexus restart rehearsal: 11 checks; durable-session guards: 9; login policy: 6.
- Nexus workspace policies: 16; existing and Assets PWA boundaries: 2.
- Assets: 30 business integration checks, including independent approval, department/finance scope, append-only audit, gate controls, stock arithmetic, imports and immutable PDF/XLSX/CSV snapshots.
- All fixtures and writes used isolated staging or explicitly named QA databases.
- Encrypted Assets backup was decrypted, checksum-verified and restored to an isolated PostgreSQL database (24 public tables). External backup destination remains to be configured.
- Build, type and Nexus FR/EN checks passed.

## Deployment boundary
Only Nexus API/Web, Orbit API, Academy, the new Assets services, and the corresponding proxy routes change. No attendance Sentinel, Kitchen, EduPay, elections, Eduplanner or other application image is replaced. Preserve existing images, databases and volumes for rollback.

## Recovery
The standard ecosystem pre-deployment backup is retained. The independent Assets backup script encrypts its database, uploads and dedicated configuration. Its age identity must be safeguarded separately. Disable ASSET_SENTINEL_ENABLED, remove only the Assets proxy routes and stop only asset_web to withdraw the new application. Academy rollback must retain the additive durable tables; never drop business data.

## Continuing enhancements
This first production release does not claim completion of every advanced item in the master specification. Reservation calendars, loan extensions/partial returns, richer historical reconstruction and advanced alert acknowledgement remain follow-up work. Production notifications are restricted to real committed workflows; staging notification relay remains disabled.
