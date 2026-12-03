# Student and parent result periods

The learner dashboard and family overview identify the school year, semester and
quarter of the displayed verified average. Each published grade and report card
also shows its own recorded reporting context. French labels use *semestre* and
*trimestre (quarter)*; English labels use *semester* and *quarter*.

The frontend formats the academic metadata already returned by Nexus. It never
assigns the current school year from a publication date. Missing historical
metadata is explicitly marked as not specified. Semester summaries and annual
finals describe their aggregate scope instead of inventing a quarter.

Course overview cards now group by course identity **and academic period**, so a
course recorded in different quarters or years no longer produces a combined
dashboard average. This does not change the official report-card average,
credit-weighted GPA, report document, stored grade, visibility policy or API.
Published-grade filters show readable labels, sort reporting periods, and search
both canonical and translated period titles.

## Validation

Run the eight scenario tests with a Node runtime supporting TypeScript stripping:

```sh
node --experimental-strip-types --test ops/academic-result-period/tests/periods.mjs
```

`tests/browser-proof.cjs` exercises the built frontend on a private staging
origin. It intercepts API requests with synthetic learner/family records and
blocks all external origins. It checks both roles in FR/EN and light/dark themes
at 390, 820 and 1440 pixels: 24 configurations. Coverage includes explicit period
labels, separate course/quarter/year averages, quarter filters, report-card
context, changing between two children and horizontal overflow. It also measures
the period panel's text/background contrast. It never logs in to a real family
account, writes school data or calls the production API.

Build the existing Nexus frontend normally, preserving its API and Jury public
build arguments. The production scope is **nexus_web only**. Back up its current
static files, image reference and release configuration; retain the previous
image for rollback. Recreate only that service with `--no-deps --no-build`, check
its health and public version, and verify the other service IDs/images stay
unchanged. No database migration is involved.
