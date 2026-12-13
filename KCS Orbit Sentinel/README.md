# KCS Orbit Sentinel - Assets / institutional heritage

Production: https://kinshasachristianschool.org/kcs_orbit_sentinel/

This is the asset-protection application (KCS_ASSET_SENTINEL). It does not replace Attendance Sentinel (KCS_SENTINEL, /sentinel/). No additional subdomain is required.

## Production identity and data
Open **KCS Assets · Protection** from Nexus or use the official address. Existing institutional credentials, the active Nexus workspace and current asset grants determine access. Assets does not maintain a separate school password table. Production uses its dedicated asset_sentinel database and persistent upload volume. No demonstration seed is included in the immutable production image. The fixture runner refuses any environment/database other than the explicitly named staging environment.

The application has an independent PWA manifest, /kcs_orbit_sentinel/ scope, install icons, owned cache namespace and update flow. The browser tab uses the official KCS logo copied from KCS Nexus/frontend/public/images/kcs.jpg. The Assets service worker never caches API responses or private PDFs and never intercepts another application.

Old /asset-sentinel/ links redirect to the canonical path while preserving report-verification paths and query strings. Existing app sessions may require a new sign-in because the cookie origin/path changes; credentials and recorded business data remain unchanged.

## User guides
**User guide / Manuel d’utilisation**, in the overview group, is visible to every authorised asset role. English and French illustrated guides can be read in the full-screen PDF reader or downloaded. The eight-page production edition covers current access, role responsibilities, registers, custody, loans, gate controls, inventory, stock, reports, audit and PWA installation. Illustrations are explicitly identified as captures from the validation environment.

## Operational modules
Registers, digital passports, labels, assignments, transfers, loans, gate passes, incidents, maintenance, acquisitions, disposal, inventory, consumables, licences, valuation, private evidence, audit and snapshot-based PDF/XLSX/CSV reports follow role and department scopes. Protected approval requires an independent authorised actor. Runtime audit access is append-only. Encrypted device drafts are limited to inventory/incidents; protected gate, financial and approval actions require online confirmation.

## Deployment
ops/asset-sentinel/build-production.sh builds an immutable commit image using /kcs_orbit_sentinel/. The application has its own production Compose services, PostgreSQL owner/runtime accounts, integration keys, session wrapping key and storage. Existing school passwords are never copied or changed. Keep private configuration under /etc/kcs-orbit with mode 600.

Only Assets, its Nexus launch/PWA boundary and the corresponding proxy routes need to change for this URL release. Attendance Sentinel and all unrelated applications retain their services, volumes and PWA identities. Keep previous tested images/configuration for rollback. Never use destructive resets, volume pruning or a whole-ecosystem Compose deployment.

## Backup and recovery
Daily encrypted database, upload and dedicated-service configuration backups are enabled. An isolated PostgreSQL restoration has been tested. Preserve the age private identity separately. External backup storage remains to be configured.

## Tests and continuing enhancements
Business integration tests refuse databases whose names do not explicitly contain qa or test. The staging fixture additionally requires APP_ENV=staging and asset_sentinel_staging. The 30 business checks, role/workspace guards, PWA boundaries, browser navigation and document rendering are recorded in release evidence.

Advanced reservation calendars/extensions/partial returns, richer historical reconstruction and alert acknowledgement remain planned enhancements. Hardware RFID/NFC/MDM/GPS and external AI providers are not configured. Insights use verified rule queries and do not claim predictive theft detection.

Designed by LOKALA LOMBOTO Jonathan. Protect. Track. Preserve.
