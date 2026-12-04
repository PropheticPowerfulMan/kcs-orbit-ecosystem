# Eduplanner entry, teacher live classes, historical results and article albums

## Runtime scope
- Eduplanner Web: production public configuration is required and validated at build time. A VPS build cannot silently fall back to demo identities. Server keys are rejected by the build validator. Existing one-use SSO tickets and selected institutional workspaces remain unchanged.
- Nexus API/Web: teachers start their own enrolled classes without a leadership activation flag. Ownership, enrollment, period writability, room limits, blocked participants, real video infrastructure and class end rules remain enforced. The legacy settings endpoint is retained for compatibility; it does not gate individual classes.
- Nexus API/Web: Student and Parent result views select recorded school year, semester and quarter. Historical averages reuse official credit weighting and report-card corrections. Empty periods remain empty. Publication policy is applied before aggregation, and parent financial clearance is preserved. Responses and UI state are keyed by learner and selection; cancelled requests cannot relabel stale data.
- Shared SuperAdmin/Media newsroom: article albums support up to 24 uploaded JPG/PNG/WebP images, captions, reordering and removal. The cover and document attachments retain their existing behavior. Albums persist atomically with the article using the existing JSON metadata store. Public article pages show the gallery with an accessible image viewer. No schema migration.

## Validation
Tests run in private Docker staging, never against production student data. Browser fixtures intercept application requests and block external domains. Authenticated API tests enforce the database hostname `jury_db` and database `learning_stage_20261127`, use synthetic accounts and disable SMTP/external integrations. Never commit the fixture token file or QA environment.

- Eduplanner: six build-configuration cases, institutional login and selected-role tests; browser ticket consumption, all four roles, expired ticket, baseline demo reproduction and actual Nexus Teacher launcher.
- Domain tests: quarters, semesters, annual summaries, credit weighting, missing periods, official-card precedence and hidden subjects.
- Authenticated API: historical results and visibility boundaries, album persistence/validation/authorization, teacher live lifecycle while the old activation flag is false, unauthorized access and ended-class rejection.
- Browser: Student/Parent historical selectors in EN/FR, light/dark, 390/820/1440 px; empty/error periods, retry and delayed child switching. Album editor/public viewer for SuperAdmin and Media. Existing 14 cover-upload regression configurations. Teacher live controls with independent technical-readiness checks.

## Targeted release
Build and test `nexus_api`, `nexus_web`, `lessonplan_web` only. Preserve `lessonplan_api` and every unrelated image/container. Back up production data, upload files, static bundles and release pins before changing the three targets. Verify public bundle hashes, mandatory update versions, API/database health, logs and unchanged unrelated container IDs. Keep the previous images and release pins for rollback.
