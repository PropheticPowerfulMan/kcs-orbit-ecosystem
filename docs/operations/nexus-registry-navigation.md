# Nexus registry navigation regression

The canonical SuperAdmin recovery route is /admin/student-archives. Older /portal/admin/student-archives links redirect there without discarding their query or fragment. All directory shortcuts stay within the existing React Router application.

Principal and administrative-staff directories use the existing compact registry response. Overview, contacts, finance and admissions update independently; they do not delay displaying a successful directory response. A failed or incomplete response keeps the last valid directory and exposes a localized retry. Request sequence guards discard late replies after a refresh or navigation.

The browser regression exercises the actual built application in English/French at desktop, tablet and phone widths, with synthetic accounts and mocked API responses. It checks each archive shortcut, the legacy redirect, Principal parent/class filtering, delayed optional services, a failed refresh and a successful retry. It never archives a real person or sends mail.

Serve the frontend production build on a local or isolated QA origin, make Playwright available, and run:

    NEXUS_TEST_URL=http://localhost:8097 node tests/principalRegistryNavigation.browser.cjs

Optional PLAYWRIGHT_MODULE points to an installed Playwright module; NEXUS_TEST_ARTIFACTS chooses the screenshots/report directory. No application dependency or database schema changes are required. Deployment scope: Nexus Web only.
