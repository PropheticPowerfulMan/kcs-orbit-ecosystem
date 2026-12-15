# School certificates and year-end awards

SuperAdmin > Certificates keeps the existing administrative certificate center and adds a separate Year-end awards section. Existing administrative document wording, frames, emblems, signatures, QR placement and filenames are retained; narrative paragraphs are justified in browser printing and server PDFs.

The nine school categories are Best Shining Student, Bookworm Award, Christlike Character Award, Diploma, Graduation Certificate, Honor Roll, KCS Spirit Award, Most Improved Student and Most Involved Parent. The school decides eligibility. No grade threshold, automatic selection or graduation decision is invented by the software.

Recipients are verified from Nexus records. The parent distinction names the parent, never the child. Search supports recipient names, learner identifiers and linked children/classes. The SuperAdmin selects up to 25 named recipients, confirms the school's criteria and confirms issuance in the dedicated dialog.

Issuance saves separate English and French PDF bytes with immutable document references, file hashes and audit records. Original PDFs remain available after an identity update. Repeat requests with the same idempotency key reuse their existing documents. Both languages use the configured certificate authority and official KCS emblem, watermark, signatures and footer QR. Issuance records retain the class/year snapshot. When an official placement snapshot exists for the selected school year, its grade and section are used instead of the learner’s current class.

Mail delivery is explicit. Only currently linked, active parents can be selected, and a parent's own award can be delivered only to that parent. The existing registered-family resolver includes additional family addresses and deduplicates shared addresses. Email language is selectable FR/EN; the attachment is always the saved English PDF. Nexus inbox delivery and the existing certificate receipt mechanism are reused. Queued or SMTP-accepted mail is never described as parent-confirmed receipt.

Archived learner inclusion is explicit. The ordinary mail block remains in force. A narrowly verified final-award document can reach a currently linked active parent when the learner has graduated or its archived inclusion was explicitly approved. A parent's own distinction is about the parent, not the child's login state. This exception requires the exact saved award identity, fingerprint and PDF hash; blocked parents and unrelated families remain blocked. It never reactivates accounts or exempts generic communications.

Implementation uses existing database tables, with no schema migration or dependency update. Saved PDFs use MessageAttachment storage and their SchoolAward audit record as the document registry. Deployment scope is Nexus API and Nexus Web only. Existing issued attachments remain unchanged.

Validation uses a dedicated synthetic PostgreSQL database, a local Orbit fixture and the actual router, authentication, PDF generator and mail queue contracts. The integration fixture refuses every database host/name except certificates-awards-db-qa/awards_qa, and requires RUN_AWARD_DB_TESTS=1. No production recipient or SMTP worker is used. The committed browser regression tests the real built app against that isolated API, with mocked unrelated portal endpoints, on desktop/tablet/phone in FR/EN. Serve it on localhost or HTTPS so its security context matches production.

Tests:
- backend/tests/schoolAwards.integration.mjs and schoolAwards.fixture.mjs
- frontend/tests/schoolAwards.browser.cjs (PLAYWRIGHT_MODULE, NEXUS_TEST_URL and AWARD_QA_ARTIFACTS are optional overrides)
- Existing certificate receipt regression

Visual verification additionally rasterizes every FR/EN award and existing certificate, decodes the QR and checks the page/footer bounds. Existing administrative PDFs are compared against the previous production renderer: text is preserved and pixels outside the narrative are identical.
