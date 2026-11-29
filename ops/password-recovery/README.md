# Password recovery and confidential suggestion validation

## Recovery checks

- Nexus: email and Orbit access-code recovery; opaque links expire after 30 minutes; issuance and consumption serialize on the user row. Conditional consumption, password-state checks, sibling-token invalidation and refresh-token removal prevent repeated resets. No request changes a password before confirmation.
- Sentinel, Academy and Kitchen consumer: application-scoped Nexus credentials. Tests captured their recovery emails, rejected a token used for another application, accepted exactly one of two concurrent resets, verified the new login and checked that Nexus and other application hashes stayed unchanged.
- Kitchen manager and cashier: local recovery links use a purpose-derived signing key, the local account version and an email digest. Atomic version updates consume the link and expire older local sessions. Active-account checks remain enforced. The registered email receives the link through the existing Nexus mail bridge; no institutional consumer password is modified.
- EduPay and Savanex: recovery now sends a validation link instead of replacing the password when recovery is requested. Savanex uses Django tokens with a 30-minute timeout and locks the user before consumption. EduPay binds opaque tokens to its current password hash and conditionally consumes them.
- EduSync: five in-memory regression tests cover unchanged passwords on request, single use, expiry, replacement of older links and unknown accounts. Issuance and reset now also serialize on the local user to avoid conflicting sibling-token updates.
- Eduplanner: the deployed service reports federation ready. Its unmodified server and actual Supabase SDK were exercised against a synthetic provider and local SMTP capture; a recovery email with the correct login redirect was captured. No real Supabase account was reset.
- Election platforms use the Nexus institutional authentication endpoint; Jury returns institutional users to Nexus. They do not gain another password store in this patch.

All integration identities and recipients were synthetic `.invalid` accounts in separate QA databases. The capture server rejects real email domains. No real parent or employee password was reset for testing.

## Parent email and receipt branding

The school crest is `KCS Nexus/frontend/public/images/kcs.jpg`. The derived, pre-faded `kcs-email-watermark.png` preserves the same crest. Nexus, EduPay and Savanex email templates use this asset without changing parent message content or attachments. All four document-receipt pages use the crest in the header and success dialog; their image policy permits only the page origin and the official school domain.

The existing report-card, transcript, certificate and message signature/acknowledgement checks remain in place. A synthetic, genuinely signed message receipt was acknowledged through the real public route and the database confirmation was verified. SMTP acceptance and image opens are still not treated as recipient acknowledgement.

## Confidential Suggestion Box

The shared component updates every existing placement: Teacher, Parent, Student, Staff and Administration. It includes bilingual topic choices, accessible writing controls, a 5,000-character limit, retained text on failure, explicit server-acknowledged success, a responsive registry, filtering and a centered, scrollable detail dialog. The privacy copy describes the existing authorized-administrator access accurately. SuperAdmin virtual session IDs resolve to a real database actor; status and audit updates are atomic.

Browser checks used 390, 768 and 1440-pixel layouts, both themes and both languages. Real synthetic submissions and administrator status updates succeeded. Screenshots were inspected and an initially compressed mobile header was corrected before release.

## Targeted release boundary

Runtime changes are limited to `nexus_api`, `nexus_web`, `kitchen_api`, `kitchen_web`, `edupay_api`, `edupay_web`, `savanex_api`, `savanex_web` and `edusync_api`. No database schema migration is introduced. The sources used as baselines match the currently deployed service revisions. All five affected databases and static interfaces were backed up; dump restore indexes were verified and rollback image references retained. Other application containers must retain their existing IDs and images.

The QA evidence and private training fixtures are retained outside Git under `/opt/kcs-orbit/staging/password-recovery-branding-20261129`. Secrets, raw reset links and captured MIME files must never be committed.

The opt-in `tests/distinct-links.integration.py` harness replays two distinct valid links concurrently against the disposable QA containers. Set `KCS_RECOVERY_QA_DIR` to the protected evidence directory above. It refuses non-QA database names; fixture secrets and generated links remain outside Git.
