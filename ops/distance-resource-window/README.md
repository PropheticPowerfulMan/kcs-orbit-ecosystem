# Distance-learning resource window

Replace the class card's focusable screen-reader-only file input with a real Add resource button and the existing accessible SchoolFormDialog. The dialog has an internally scrolling body, a separate footer, viewport resize handling, a nonfocusable hidden native picker, explicit upload, local validation, retained selection after errors, busy dismissal protection and server-confirmed success. FR/EN and existing authorization, endpoint, file types and 10 MiB limit are preserved.

The baseline native picker returned focus to an absolutely positioned input. The correction avoids that focus target; no global layout or shared dialog CSS is changed.

Private staging browser verification: six viewport/theme/language cases (320x568, 390x844, 844x390, 820x1180, 1440x900, 1280x720), including native picker cancellation, long filenames, resize to 360px high, Escape/cancel and restored scrolling; two client validation cases; server signature rejection; simulated server unavailability retaining the file; real upload with busy dismissal protection and one stored resource; enrolled learner exact-byte download without management action; SuperAdmin dialog. Total: 13 checks. Production Web build, TypeScript and i18n pass.

The check script expects private synthetic fixtures in /qa/fixtures.secret.json, a test lesson in /qa/test-class.json, Playwright at /runtime/node_modules/playwright and the private resource-window-qa.test gateway. It blocks external browser requests. Never run its writes against production.

Deploy Nexus Web only, after a verified static/pin backup. Preserve the other 28 production container IDs and images. No API, schema, account, Academy or stored-resource change.
