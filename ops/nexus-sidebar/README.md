# Fast Nexus sidebar and live classroom presentation

Only Nexus Web changes. The desktop sidebar, its spacer and identity labels no longer run width/exit animations when toggled. The mobile drawer remains mounted and is shown/hidden immediately. Role-specific menus, routes, theme colours and permissions are unchanged.

Navigation state is isolated from the general UI store. Only the desktop frame, spacer and toggle subscribe to collapse changes; the navigation content stays mounted. The saved collapsed preference is migrated from the previous kcs-ui entry, then persisted separately. Mobile open state is never restored on reload. Storage failures do not prevent using the controls.

Validation: build, i18n/TypeScript, seven state/storage scenarios (including legacy preferences, blocked storage and no general UI notifications during hundreds of toggles), and browser checks across nine roles, phone/tablet/desktop, English/French and light/dark. Checks cover rapid toggles, width synchronization, unchanged routes/links and unsaved fields, reload persistence, Escape and outside closure, and a four-times CPU slowdown comparison against the previous production bundle.

Deploy only nexus_web using the tested immutable image after verifying a backup of the previous Web bundle and release configuration. All other 28 production container IDs/images and configured health checks must remain unchanged. There is no backend, database schema or data change.

## Live classroom presentation
Microphone, camera and screen sharing controls show their actual enabled state and remain disabled without a connection. The end-for-everyone action retains the existing confirmation and leave retains its separate behavior.
A bounded discussion feed presents real received messages, author initials, optional local receipt times, own-message styling and an anchored composer. Messages remain plain text; the existing reliable transport and 100-message session limit are preserved. New messages do not force the scroll position when a participant is reading earlier comments.
Lesson cards distinguish their actual status, course/class, schedule in Kinshasa time, academic period and actions/resources.

The UI test harness bundles the actual production components with a fake media transport and API only under private QA. It never requests real devices or joins a school class, and is not included in the deployed image. Its checks cover media callbacks, messages and escaping, confirmed end/cancellation, learner restrictions and disconnected controls.

## Verified release evidence
75 passing scenarios: 54 sidebar browser cases, 14 classroom UI cases and 7 state/storage cases. The isolated 4x CPU slowdown comparison measured a median toggle-to-paint of 898.3 ms for the previous production bundle and 252.5 ms for this candidate (71.9% lower). This is a controlled browser measurement, not a latency guarantee on every device. Build, TypeScript and i18n checks passed.
