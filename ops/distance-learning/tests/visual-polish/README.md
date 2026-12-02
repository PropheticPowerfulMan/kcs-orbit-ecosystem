# Nexus visual polish — 2 December 2026

## Public website photographs

Only the home hero keeps the complete source photograph (`contain`). Other
editorial photographs return to the existing `cover` framing. Desktop keeps the
approved side-by-side composition. Phones and tablets use the complete photo as a background behind Welcome,
with a scoped readability veil and text above it. Desktop keeps its natural
photo aspect ratio. No CMS DOM keys, image URLs, publication records or source bytes change.

## Distance learning

The header explicitly retains its dark teal background in both themes; global
light-mode card styling must not replace it. Refresh, Start a videoconference and
Schedule a class have visible frames, readable states and separate fixed-size
icons. Starting video remains disabled until leadership activation. This patch
does not activate remote learning or change its permissions or class lifecycle.

## Official transcript

The canonical template gains restrained rounded details and an ivory edition
label. In print, its fixed watermark extends across the physical paper margins
instead of centering within the asymmetric printable area. This applies to each
page, including continuation pages. Existing official-document APIs and emailed
PDFs use this same template; the Principal, ST and family viewers retain their
existing permissions. Academic formulas, rows, source identity and QR data are
unchanged.

## Validation

- Frontend TypeScript, i18n checks and production Vite build.
- Backend TypeScript build and 18 existing transcript/template/filename tests.
- `browser-proof.cjs`: six viewport/device combinations (390, 768, 820, 1024,
  1366 touch and 1440), natural photo proportions and the mobile/tablet background behind Welcome;
  original photo frames on six other public routes; teacher/admin video header
  in FR/EN, light/dark, standby/ready; real button/text/icon geometry, actual
  background, WCAG contrast and scheduling-dialog behavior. Private QA origin
  and response-boundary checks prohibit production use with synthetic accounts.
- `transcript-fixture.mjs` creates 128 synthetic high-school records across four
  school years. Generate baseline and candidate using the same `FRONTEND_URL`.
  `render-transcripts.mjs` uses the production Chromium renderer and PDF options,
  offline with scripts disabled. `verify-transcript.py` requires PyMuPDF and
  compares all printed content, academic summaries and digital identities. It
  requires exactly one centered 135 mm watermark on every page (one CSS pixel
  tolerance for Chromium rasterization), checks text is within the paper and
  renders all eight pages for visual inspection.

Runtime fixtures, tokens, screenshots, HTML and PDFs are private QA artifacts and
are not committed. The scripts use `/qa` as their artifact mount and are run in
the existing isolated staging network. No schema migration is required.

## Targeted release

Deploy only `nexus_api` and `nexus_web`, after a verified Nexus database/upload/
web backup. Keep rollback images and verify exact tested image IDs, public
version/CSP, unchanged home publications, and unchanged container/image IDs for
the other 27 production services. The report-renderer image stays unchanged.
