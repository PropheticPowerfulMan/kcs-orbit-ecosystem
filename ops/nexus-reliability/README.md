# Nexus and Jury reliability regression checks

This change set covers fresh and resumed Jury entry, targeted syllabus visibility
(including historical versions), the authenticated in-dashboard PDF reader,
media upload admission and official student matricule suffixes.

## Boundaries

The HTTP harness refuses any database other than
`jury_db/recovery_stage_20261129`, requires
`JURY_ENVIRONMENT=staging-reliability`, and requires the private
`https://reliability-qa.test` Jury origin. It must never be pointed at production.
Email and SMS configuration are disabled in this environment.

The harness creates only synthetic users/course records, notifications and
temporary Jury sessions in that isolated database. Its simulated session failure
uses a trigger restricted to its synthetic learner and removes the trigger in a
`finally` block. Do not remove these guards to run against a different database.

## Checks

- Compile the complete Nexus API, Nexus Web and Jury Web.
- Run the existing media validation, private syllabus routing, syllabus audience,
  institutional student alias, Jury scoring and publication unit tests.
- Execute `tests/http.mjs` inside the isolated API container from its backend
  working directory, with the supplied test photograph under
  `/tmp/reliability-input/IMG_6732.JPG.jpeg`.
- Check real HTTP recipient isolation for one learner, a class/section and an
  explicitly confirmed course-wide audience. Earlier private versions remain
  visible only to their own recipients.
- Verify that a failed Jury session insert does not consume its launch ticket,
  that an existing session can resume only its own old link, and that replay or
  another account is denied.
- In the private browser environment, verify PDF rendering, exact recipient
  names, post-send selection reset, mobile/light/dark layouts, and the website
  editor upload/publish path.

Only Nexus API/Web and Jury Web belong to the release. No database migration or
gradebook data change is required.

The companion `tests/student-alias.mjs` runs a local mock institutional directory
and the real compiled Nexus login router against the same isolated database. It
checks suffixed matricules, unchanged credentials, unique-account resolution,
2FA, locks, archived/blocked accounts, and directory unavailability. Copy it to
the backend working directory before executing it; never run it on production.

Existing published syllabus audiences are preserved by this release. An empty
new selection never inherits the previous publication audience.

## PDF reader under production CSP

`tests/pdf-reader.cjs` runs only against `https://reliability-qa.test`, requires
the `syllabus-reader-20261202` boundary header and exactly matches the captured
production CSP from `/qa/production-csp.txt`. Use synthetic `/qa/actors.private.json`
fixtures from the isolated database; neither file is committed. The test blocks
HTTP(S) requests to every other origin.

It verifies current and authorised historical documents in EN/FR and light/dark
layouts on mobile, tablet and desktop, download, close/reopen, retry after a
simulated canvas failure, and the unchanged URL-based handbook reader across
two pages. It rejects PDF connection/worker CSP violations. Run it with the
Playwright runtime available at `/runtime/node_modules/playwright`.

Syllabus preview passes the already-authorised PDF bytes directly to PDF.js.
The object URL remains solely for download. The shared reader copies incoming
bytes before worker transfer so its retry cannot reuse a detached buffer.
No CSP relaxation, file permission change, API change or migration is needed.
