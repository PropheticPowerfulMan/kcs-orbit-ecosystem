# Nexus VPS console

Only the configured Nexus SuperAdmin in the admin workspace may access /admin/server-console. The API uses a read-only bind of the bridge directory. The private Unix socket accepts fixed requests, without shell commands, database credentials or Docker access from the web application. The host process requires local Docker access and starts only existing backup units. Review the agent as privileged code.

## Observation and operation

- Every minute the service samples CPU, RAM, disk, the two production Compose projects, backup metadata and timer state. The history covers up to one day. Running without a health probe is distinguished from a passing health check. Missing or old samples block operations.
- Local, mirror, isolated recovery rehearsal and asset actions request existing systemd jobs. Check last successful completion after starting a job. No schedule is replaced. Drive requires authorization of KCSRecovery and remains independent of the local copy.
- Preview considers at most 30 unshared, inactive, immutable regular BuildKit cache records unused for at least 14 days. The host verifies the exact IDs again on confirmation, the preview expires after 180 seconds, and each approval is single use. No fallback to unfiltered pruning. Neither images nor volumes, snapshots, data files, logs or release trees are cleaning targets.
- The API logs requests with their operation name. No secret, raw backup data or shell output belongs in the activity log.

## Portable copy

The SuperAdmin chooses a unique 20–100 character recovery phrase on the official HTTPS site. Do not reuse the Nexus password. Place the phrase in the school's password manager, with an independent offline recovery procedure. Restic copies only the latest local snapshot into a new, independently encrypted repository and verifies all its data before archiving. The temporary encrypted TAR is available to the SuperAdmin for 24 hours. Save it on independent storage, verify its SHA-256 and keep the phrase elsewhere. The automatic local and cloud repositories use their own recovery secret.

On an isolated recovery host, extract the TAR. From the parent directory run:

    restic -r ./KCS-Restic check --read-data
    restic -r ./KCS-Restic snapshots
    restic -r ./KCS-Restic restore latest --target ./KCS-Recovery

Inspect the manifest, database dumps and volumes, validate integrity and rehearse the restoration before switching traffic. Never overwrite the running system from the dashboard. Use the continuity runbook for the central repository and Google Drive. A server-local backup alone cannot protect against loss of the server.

## Deployment

Install the reviewed systemd unit and start it before recreating nexus_api with its read-only mount. Verify the host service and both project inventories. Update the integrity reference only for the reviewed Compose file, keeping all other controls unchanged. Roll back the previous service images, Compose definition and integrity reference together if any health check fails.
