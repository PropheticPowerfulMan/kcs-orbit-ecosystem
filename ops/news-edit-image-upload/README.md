# News & Events cover uploads

The article and event editors in Website Management → News & Events reuse the
existing cover-image picker. Editors can upload JPG, PNG or WebP files up to
10 MB, preview them, keep using an HTTPS link, or remove the selected cover.
Uploading stores the returned server URL in the draft. The existing Update or
Publish operation saves the cover on the article or event.

The form blocks Update, closing the edit dialog, and newsroom navigation during
upload. Failed uploads retain the previous draft URL. Uploaded news covers are
classified as News & Events with news/event/cover tags. Existing video-cover
callers retain their default category, tags and labels. Website Pages and its
visual editor are unchanged.

## Verification

`browser-proof.cjs` runs the built frontend on the private staging origin
`https://news-upload-qa.test`. All API data is synthetic, API calls are intercepted,
and external origins are blocked. Fourteen configurations cover SuperAdmin at
390/820/1440 px in FR/EN and light/dark themes, plus two Media regressions. Checks
cover upload/preview, Update and reload, unchanged article content and event
timing, cancel behaviour, invalid files, server failure, saving/closing during a
slow upload, and existing video-cover defaults.

`api-proof.mjs` uses the existing production API image against the isolated
`learning_stage_20261127` database on `jury_db`, with a private mounted upload root.
It verifies upload preflight, an actual PNG upload, byte-for-byte retrieval,
updating and re-reading an article cover, and updating and re-reading an event
cover. It deletes its synthetic article, event and media item afterwards. A
short-lived SuperAdmin token is signed with the isolated API's own secret.
No production account, file, database or message is used or modified.

The frontend production build includes translation checks and TypeScript.
Deployment scope is **nexus_web only**. Keep a verified backup of its static
files and release configuration, deploy the exact tested image with `--no-deps`,
and verify the other 28 services remain unchanged and all 29 services healthy.
The API, database schema and storage service need no changes.
