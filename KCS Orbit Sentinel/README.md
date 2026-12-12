# KCS Orbit Sentinel - institutional assets

**Review build 0.1. Staging only. READY_FOR_PRODUCTION_REVIEW = NO.**

This is a new property-management application. It does not replace the existing
Sentinel attendance service. Its integration identifier is `KCS_ASSET_SENTINEL`;
attendance retains `KCS_SENTINEL`.

## Review addresses

- Active staging: https://staging.kinshasachristianschool.org/assets/
- Proposed production: https://assets.kinshasachristianschool.org/
  (not provisioned or active).
- The review credentials are delivered privately, outside Git. They belong only
  to Nexus staging review accounts. Do not reuse them in production.

## Implemented review paths

The React interface provides 25 role-filtered sections, light/dark themes,
desktop/tablet/phone layouts, its own PWA manifest and a full-screen PDF reader.
The data is persisted in a dedicated PostgreSQL database. Every demonstration
asset is labelled DEMO; the displayed indicators are calculated from those rows.

The backend implements physical/intangible asset records, revocable labels,
custody and acceptance, transfers, loans, single-use gate passes, incidents,
maintenance, acquisition and disposal workflows, inventory snapshots,
consumable stock, licence seats, approved depreciation, imports, attachments,
audit history and snapshot-based PDF/XLSX/CSV reports. An approval must be made
by a different authorised actor. Department scopes are checked at the operation
boundary; financial fields have separate permissions.

UUID operation keys, payload hashes, current-authority hashes, serializable
transactions and revision checks protect retries and concurrent edits. The
runtime database account cannot update/delete audit events. Audit hash chains
provide tamper evidence within the application's trust boundary, not protection
against the infrastructure/database owner.

Device drafts are restricted to inventory observations and incidents. They use
actor-bound AES-GCM storage with a non-extractable browser key, a 24-hour expiry,
an explicit online review and a server acknowledgement before local removal.
No gate authorisation, approval or financial decision is valid offline. Browser
storage is not a backup and may be cleared by the device.

## Identity and integration boundary

No user/password table is created by this application. A narrow Nexus bridge
verifies the existing identity and active workspace. The launch mechanism uses
an opaque two-minute ticket and an audience-restricted delegated token stored
encrypted on the server. Asset sessions use an HttpOnly cookie, origin checks
and a CSRF token; source identity and current grants are rechecked on requests.

The staging setup uses a separate identity adapter and a read-only central
access adapter connected only to staging data and staging credentials. It does
not reuse production integration secrets. Identity, directory, calendar and
narrow notifications are the intended integration surface. It does not write
grades, payments, attendance or identity passwords.

The official Orbit application catalogue/permissions registration and common
Nexus frontend launch button are **not yet delivered**. The bridge is guarded by
`ASSET_SENTINEL_ENABLED`, off by default in the production code path. Its additive
Nexus launch-ticket migration has been applied only to the staging database.
The Nexus notification relay is disabled in staging. No real email was sent.

## Structure

- `backend/src`: Express domain services, policy and HTTP routes.
- `backend/prisma`: asset database schema and additive migrations.
- `backend/test`: isolated PostgreSQL business tests and DEMO staging fixture.
- `backend/assets`: the KCS public-school logo and bundled report fonts.
- `frontend/src`: role-aware interface, PDF reader and device drafts.
- `frontend/public`: distinct PWA assets; no API/private-PDF caching.
- `shared/modules.json`: bilingual module catalogue.
- `documents`: illustrated EN/FR guides, presentation and deployment plan.
- `../ops/asset-sentinel`: staging-only compose and read-only central adapter.
- `../KCS Nexus/backend`: default-off identity/launch bridge.

## Reproducible checks

Use a disposable database whose name explicitly contains `qa`. The integration
runner refuses a production database. Provide a separate `DATABASE_URL` and run
`node test/integration.mjs` from the backend with installed locked dependencies.
Each run uses an isolated organisation namespace and does not reset a database.

Frontend: `npm ci`, then `npm run build`. The backend dependency and frontend
dependency lockfiles are included. Keep build and runtime environments separate.
The staging compose file expects externally supplied private environment files;
it deliberately contains no passwords, keys or filled production configuration.

Verified on 12 December 2026: 30 PostgreSQL business tests passed; 24 browser
navigation/responsive checks passed with no page errors. Additional browser
checks cover the actual full-screen PDF renderer, public snapshot verification
and encrypted local drafts. The review evidence is retained in this task's
private artifacts; screenshots and sanitised result receipts may be committed.

## Before any production release

1. Complete school acceptance testing, catalogue mapping, role grants and the
   remaining advanced requirements below.
2. Create an immutable production image and a reviewed migration job. Baseline
   the initial staging schema explicitly; never reset an existing database or
   run every Nexus migration as a side effect of launching this application.
3. Provision separate production database/runtime owners, private attachment
   storage and secrets. Configure the PWA/API base path for a dedicated root
   domain; the current staging manifest uses `/assets/`.
4. Implement encrypted backups, prove an isolated restore, then configure the
   school's future off-server backup destination. Check VPS disk/capacity first.
5. Register `KCS_ASSET_SENTINEL` in Orbit, integrate the default-off Nexus launch
   button and verify real roles, blocked accounts, tickets and notifications.
6. Complete the scoped security review and remediate release blockers. Check
   all dependency advisories again before release.
7. Obtain explicit production approval; only then provision DNS/TLS and deploy
   the new asset services and the exact Nexus/Orbit integration changes.

Advanced work still open includes non-overlapping reservation calendars and
extensions, partial returns, post-dispatch reassignment, identifier-correction
UI, assisted import templates, complete archive pagination/date filters,
historical operational reconstruction, alert acknowledgement/re-arming, and
production notification/backup rehearsal. Hardware integrations, RFID/NFC, MDM,
GPS and external AI providers are unconfigured. The current insight engine uses
verified rule-based queries and does not claim predictive theft detection.

## Release and rollback discipline

Preserve the attendance Sentinel service, its database, scope and PWA identity.
Do not redeploy Kitchen, EduPay, Academy, Jury or elections as part of this new
app's release. Record service IDs/images before and after a targeted release.

Rollback means disabling the launch flag/button, removing only the Assets route
and stopping its web service while preserving its database, volumes, reports
and audit. Restore only from a tested backup into an isolated database first.
No destructive reset, global compose down, image prune or volume prune belongs
in this procedure.

The staging compose uses source mounts for rapid review. It is not a production
deployment recipe. The proposed production URL and PWA handoff are not promised
as provisioned; installed-app link capture remains controlled by the OS/browser.

Designed by LOKALA LOMBOTO Jonathan. Protect. Track. Preserve.
