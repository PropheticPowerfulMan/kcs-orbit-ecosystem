# KCS Emergency Drive recovery

When the regular mirror fails, systemd starts a separate encrypted rescue job. This leaves normal cloud alerts and local retention safeguards intact. A verified rescue suppresses further rescue uploads until the next day in Kinshasa. The regular mirror still runs on its own schedule.

The rescue folder must already exist on the authorized school Drive. The job requires the existing root-only Rclone configuration with drive.file access and the Restic recovery key. It reads a fresh local snapshot, creates a self-contained encrypted repository and checks its contents. It never sends a raw database dump or a recovery password. The source lock is released before the upload.

- Destination on Drive is `KCS-Orbit-Recovery/Emergency`.
- Only immutable uploads are allowed. No cloud deletion or automatic pruning.
- The emergency folder has a 20 GiB budget with a minimum 10 GiB remaining on Drive. Each emergency archive must be at most 3 GiB. The VPS must have more than 20 GiB free before starting.
- Proof is written to `/opt/kcs-orbit/backups/continuity-state/cloud-portable.json` only after downloading the file, matching SHA-256, checking the repository and restoring the databases in isolation. Save the archive name and its SHA-256 independently of the VPS.
- If space runs low or a job fails, check `systemctl status kcs-continuity-rescue.service`. Resolve Google limits with a school-owned OAuth client. Review the storage budget and retention with the school. Never discard the last known good copy.

## Recovery

Download the named archive to a separate trusted machine. Compare its SHA-256 against the independent record. Extract the verified archive into an empty protected directory. Use the school recovery key from separate custody to open the extracted `KCS-Restic` repository with Restic. Run `check --read-data` and list snapshots. Restore into an empty isolated directory with verification enabled. Follow the database, volume and configuration checks in RECOVERY.fr.md before any cutover. The snapshot identifier inside a portable archive may differ from the source identifier.

## Installation

Install the rescue service and the updated mirror unit from the systemd directory. The rescue unit has no independent timer. Reload systemd and verify the mirror's OnFailure property. The trigger does not restart any application.
