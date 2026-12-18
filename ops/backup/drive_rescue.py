#!/usr/bin/env python3
"""Fallback for a failed Drive mirror. Keep its proof separate from mirror health."""
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from zoneinfo import ZoneInfo

import continuity as backup
from continuity import require

GIB = 1024 ** 3
MAX_ARCHIVES = 20 * GIB
ZONE = ZoneInfo('Africa/Kinshasa')
DESTINATION = 'KCSRecovery:KCS-Orbit-Recovery/Emergency'
PROOF = backup.STATE / 'cloud-portable.json'


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def remote(*args, stream=subprocess.PIPE):
    # Bound API pressure on the shared client. Never log a token or CLI stderr.
    result = subprocess.run(
        ['rclone', *args, '--low-level-retries', '55', '--tpslimit', '1',
         '--drive-pacer-burst', '1', '--drive-chunk-size', '128Mi',
         '--timeout', '4m', '--contimeout', '30s'],
        stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.PIPE, timeout=3600)
    require(result.returncode == 0, 'Drive ' + args[0] + ' did not complete')
    return result.stdout


def recent(proof, today):
    return (proof.get('verifiedFiles') is True and
            dt.datetime.fromisoformat(proof['completed']).astimezone(ZONE).date() == today)


def check_capacity(used, size, free):
    require(0 < size <= 3 * GIB and 0 <= used <= MAX_ARCHIVES - size,
            'Emergency folder budget reached. Review storage before retrying.')
    require(free >= size + 10 * GIB, 'Insufficient free space on Drive')


def pack(repo, archive):
    # Only encrypted Restic objects. Never include the parent, credentials or a dump.
    with tarfile.open(archive, 'x') as bundle:
        for obj in sorted(repo.rglob('*')):
            path = obj.relative_to(repo)
            require(not obj.is_symlink() and path.parts[0] in
                    ('config', 'data', 'index', 'keys', 'locks', 'snapshots'), 'Unsafe repository entry')
            if obj.is_file():
                require(not obj.samefile(backup.KEY) and not obj.samefile(backup.DRIVE)
                        and (str(path) == 'config' or re.fullmatch('[a-f0-9]{64}', obj.name))
                        and path.parts[0] != 'locks', 'Unexpected repository object')
            else:
                require(obj.is_dir(), 'Unexpected repository entry')
            bundle.add(obj, arcname=str(Path('KCS-Restic') / path), recursive=False)


def prepare(directory):
    source = backup.REPO
    # Release the production lock before any Drive request.
    with (backup.STATE / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        current = backup.latest()
        sid = backup.validate_id(current['id'])
        require(0 <= time.time() - dt.datetime.fromisoformat(current['completed']).timestamp() < 28800,
                'No fresh local checkpoint')
        manifest = backup.verify(sid)
        backup.REPO = directory / 'KCS-Restic'
        backup.restic('init', '--repository-version', '2', '--from-repo', source,
                      '--from-password-file', backup.KEY, '--copy-chunker-params')
        backup.restic('copy', '--from-repo', source, '--from-password-file', backup.KEY, sid)
    rows = backup.snapshots()
    require(len(rows) == 1 and rows[0].get('original') == sid, 'Source mismatch')
    portable_id = rows[0]['id']
    require(backup.verify(portable_id) == manifest, 'Invalid copy')
    backup.restic('check', '--read-data')
    return sid, portable_id, manifest


def restore_readback(directory, downloaded, checksum, portable_id, manifest):
    require(digest(downloaded) == checksum, 'Remote SHA-256 mismatch')
    isolated = directory / 'isolated'
    isolated.mkdir(mode=0o700)
    with tarfile.open(downloaded, 'r') as stream:
        stream.extractall(isolated, filter='data')
    # The rehearsal must not update local or standard mirror status.
    backup.STATE = directory / 'checks'
    backup.STATE.mkdir(mode=0o700)
    backup.REPO = isolated / 'KCS-Restic'
    backup.restic('check', '--read-data')
    require(backup.verify(portable_id) == manifest, 'Readback inventory mismatch')
    backup.drill(portable_id)
    report = json.loads((backup.STATE / 'drill.json').read_text())
    require(report['id'] == portable_id and report['verifiedFiles']
            and len(report['tableCounts']) == len(manifest['databases']), 'Rehearsal failed')
    return report


def main():
    os.umask(0o077)
    require(os.geteuid() == 0 and backup.remote_ready() and backup.secure(backup.KEY),
            'Authorized KCS Drive and the repository key are required')
    os.environ.update(GOMAXPROCS='2', GOMEMLIMIT='450MiB', RCLONE_CONFIG=str(backup.DRIVE))
    today = dt.datetime.now(ZONE).date()
    if PROOF.exists() and recent(json.loads(PROOF.read_text()), today):
        print('Verified emergency copy already exists today')
        return
    require(shutil.disk_usage(backup.STATE).free > 20 * GIB, 'Insufficient VPS reserve')
    with tempfile.TemporaryDirectory(prefix='.rescue-', dir=backup.STATE) as tmp:
        directory = Path(tmp)
        sid, portable_id, manifest = prepare(directory)
        name = 'KCS-Restic-' + today.isoformat() + '-' + sid[:10] + '.tar'
        target = DESTINATION + '/' + name
        archive = directory / name
        pack(backup.REPO, archive)
        checksum = digest(archive)
        usage = json.loads(remote('size', DESTINATION, '--json', '--fast-list'))
        quota = json.loads(remote('about', 'KCSRecovery:', '--json'))
        check_capacity(usage['bytes'], archive.stat().st_size, quota['free'])
        remote('copyto', str(archive), target, '--immutable', '--checksum', '--retries', '3',
               '--retries-sleep', '25s', stream=subprocess.DEVNULL)
        downloaded = directory / 'checked.tar'
        with downloaded.open('xb') as stream:
            remote('cat', target, '--retries', '1', stream=stream)
        report = restore_readback(directory, downloaded, checksum, portable_id, manifest)
        backup.write_json(PROOF, {'id': portable_id, 'source': sid, 'completed': report['completed'],
                                 'verifiedFiles': True, 'sha256': checksum, 'bytes': downloaded.stat().st_size,
                                 'name': name, 'databases': len(report['tableCounts'])})
        print('Emergency Drive copy downloaded and restored in isolation')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Emergency copy failed:', str(error) if isinstance(error, RuntimeError)
              else type(error).__name__, file=sys.stderr)
        raise SystemExit(1)
