# Public family forms, gallery albums

Targets: Nexus API and Nexus Web only. Baseline: dfbf57e5e6557a574944327c7dbaa1ca9b8a5762.
No schema migration, password change, account provisioning or publication of school content is required by this release.

## Contact form
The public Contact us form accepts up to three documents/photos, ten MB per file and twelve MB in total. Supported formats are PDF, DOCX, XLSX, PPTX, TXT, JPG, PNG and WebP. Files are validated, stored in protected directories excluded from public upload serving and attached to the school notification email. The SuperAdmin opens Communications → Website contact messages to review the message and download its private attachments.
A stable submission reference protects retries after connectivity problems. The form clears only after a server receipt. A saved message and SMTP acceptance are distinguished; neither is described as proof that a person has read the email.

## Admissions
Successful public submissions open a centered, keyboard-accessible, scrollable receipt with the actual application number, parent/children details, documents and next steps. A retry reuses the confirmed application. Public tracking does not expose stored photos.
Pre-enrollment cards open the complete dossier in a centered dialog, including family contacts, private files and operation history. Review, interview, waitlist and rejection decisions are confirmed. Official account creation retains the existing SuperAdmin-only enrollment flow. Enrolled families cannot be downgraded; deletion remains limited to rejected, never-enrolled applications. Older email-only documents are explicitly labelled as such.

## Gallery
SuperAdmin and Media share the same photo album composer under Website management → Gallery & media. Choose one to twenty-four photographs, title, description and captions; reorder/remove before publishing. Sequential uploads retain completed files on retry. Drafts stay out of the public gallery until an atomic album publication. Individual photo editing/replacement remains available and retains album membership.
The public viewer has album selection, previous/next controls, arrow keys and swipe. Existing video/live-stream sections remain separate.

## Academic results regression coverage
Existing parent/student filters are intentionally unchanged: Semester 1 offers Quarter 1/2, Semester 2 offers Quarter 3/4, and whole-year selection offers all four. Regression tests retain year filters, privacy rules, official calculations and empty-period behavior.

## Validation and recovery
The private QA runner uses only the isolated learning_stage_20261127 database, synthetic accounts and a private SMTP capture sink. It refuses a production database or live SMTP host. API checks cover stored bytes, access denial, retry races, size/type validation, dossier transitions and album editing. Browser suites cover EN/FR, light/dark, phone/tablet/desktop, receipt/dossier scrolling, confirmations, upload retry, album navigation, result filters and existing cover/article regressions.
Tested immutable images are deployed only to nexus_api/nexus_web after a verified production database/uploads/static backup. All other production container IDs/images must remain unchanged; health and public bundle hashes are rechecked. The release script can roll back those two images/pins independently.
