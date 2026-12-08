# Academic corrections, private learning media and Academy administration

Closed-period teacher exceptions now request a reason before explicit confirmation. Newest matching directives control actual writes, including group grants followed by an individual revocation and semester/year inheritance. SuperAdmin retains override; general closure is unchanged.

Distance learning separates academic classes from private meetings. Scoped searchable invitations, immediate/scheduled rooms, Nexus notifications, host moderation and verified KCS media history support teachers, leadership, staff, families and learners. Membership is checked on every join and media connection. Parent class observation remains separate.

Learning video resources accept MP4/WebM up to 500 MiB. One MiB blocks have verified offsets and SHA-256 integrity, fsync and resumable acknowledgements. Private storage is excluded from public uploads. Final publication rechecks enrollment, ownership, account status and period protection, audits the checksum and notifies actual enrolled learners once. Scoped expiring playback capabilities recheck permissions and password resets on every media request. Native ranges allow seeking and downloading without a giant browser Blob. Unpublished transfers expire after 24 inactive hours; published resources remain archived normally.

The visible Syllabus menu and page now read Documents; existing routes, records and recipient rules are unchanged. Shining Student family mail identifies the child, class and scheduled date in FR/EN; queued typed notices are revalidated before send. Website photos accept exactly 17 MiB per file through shared SuperAdmin/Media controls; other upload limits and type checks remain enforced.

Academy uses its existing institutional session and selected workspace. The SuperAdmin receives a dedicated administration dashboard and audit view. The shared library adds up to 20 books per queue, individual confirmations/retry with stable request IDs, revision-protected title/author edits, file replacement, confirmed removal from catalogue and restoration. Old attachments and revisions remain available for audit. Teachers and students cannot write through the UI or the server.

## Validation and deployment

87 successful isolated checks: 26 functional, 3 ordinary-class regressions, 32 Nexus browser cases including real two-peer KCS video/chat, 10 private-video/library server checks, 8 Academy browser cases 4 real video transfer/playback/download cases and 4 selected-workspace/revocation checks. Builds include API/Web TypeScript, Nexus i18n and Academy Next checks. Tests use a dedicated synthetic database, disabled mail and private origins; no real user or school communication is changed.

Deploy only the tested Nexus API, Nexus Web and Academy images after verified database/upload/pin backups. Preserve all 26 other production container IDs and images. No schema migration, dependencies, proxy policy or unrelated application change is needed. Academy's repository commit is linked explicitly by the core gitlink.
