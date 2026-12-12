# Staging review and corrections - 12 December 2026

The immutable pre-correction source snapshot was reviewed in Codex Security
Standard scan `024bc75f-4709-45e0-a6aa-aaf2f483344d`. This was a parent-only,
offline source review, with no live exploit or production credential testing.
It identified two Medium authorization findings in the DEMO staging app.
The sealed report is historical evidence, not a clean bill for a production
release. Its snapshot is deliberately retained unchanged.

## Import preview authorization

List, detail and commit now share `importWhere` / `importAccess`. IT and scoped
asset managers may access only their own preview jobs. An institution-wide
Asset Manager or the canonical SuperAdmin may review imports institution-wide.
Asset creation still validates the write scope of each row at commit.

The PostgreSQL regression test proves that global IT and department-scoped
managers cannot enumerate/open another actor's financial preview, while the
author and an institution-wide Asset Manager retain the intended access.

## Executive report financial scope

Executive snapshots now stamp the exact financial source asset IDs and a scope
metadata version, and are marked confidential when containing financial data.
Every format download rechecks current role and financial asset scope. Older
Executive snapshots without that metadata fail closed and must be regenerated;
immutable snapshots are not rewritten silently.

The PostgreSQL regression test covers mixed global IT/scoped finance, finance
revocation with operational asset access retained, permitted finance access and
legacy snapshot rejection. PDF/XLSX/CSV share the same access function.

## Additional functional safeguards

- Fresh-browser launch initialises the device cookie before consuming a ticket.
- Failed transport does not discard a usable launch ticket.
- Same-device ticket recovery and cross-device replay rejection were tested.
- Multipart upload/import buffers are limited to two concurrent requests and one
  per actor, before Multer allocates the upload buffers.
- Device registers use the IT category flag, so laptops are not omitted by a
  tablet-only name search.
- Business tests refuse a database without an explicit QA/test name.

The final business suite passed **30/30** tests against a separate QA database.
Browser evidence includes **24** navigation/responsive checks, **5** PDF/local
draft checks and **5** launch/manual-reader checks. Both illustrated guides
rendered all seven pages in the actual staging reader.

These are implementation regression results, not a second full security scan.
No live production scan, full vendor-library audit or restoration rehearsal was
performed. Production readiness remains **NO** until the deployment-plan gates
are met. The initial report's root-control import anchor is
`backend/src/routes-operations.mjs:10`; its secondary preview-storage anchor
should be read at `backend/src/imports.mjs:6` in the immutable snapshot.
