#!/usr/bin/env python3
"""Encrypted, verified recovery points for KCS production. No live restore path."""
import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess as sp
import sys
import tempfile
import time

BASE = Path('/opt/kcs-orbit')
CONFIG = Path('/etc/kcs-orbit')
PRIVATE = CONFIG / 'continuity'
KEY = PRIVATE / 'repo.key'
DRIVE = PRIVATE / 'drive.conf'
REPO = BASE / 'backups/restic-v1'
STATE = BASE / 'backups/continuity-state'
HOST = 'kcs-production'
TAG = 'kcs-v1'
CLOUD = 'rclone:KCSRecovery:KCS-Orbit-Recovery/restic-v1'
DB = {name: 'kcs-orbit-' + name + '-db' for name in
      ('orbit', 'nexus', 'edupay', 'edusync', 'savanex', 'kitchen', 'sentinel')}
DB['asset_sentinel'] = 'kcs-asset-db-production'
# A surviving auxiliary database is not a usable substitute for a school database.
PRIMARY_DB = {
    'orbit': 'orbit_clean', 'nexus': 'nexus_clean', 'edupay': 'edupay_clean',
    'edusync': 'edusync', 'savanex': 'savanex', 'kitchen': 'kcs_kitchen',
    'sentinel': 'kcs_sentinel', 'asset_sentinel': 'asset_sentinel',
}
VOLUMES = ['kcs-orbit-production_' + n for n in (
    'nexus_uploads', 'edupay_receipts', 'jury_private_files', 'savanex_media',
    'savanex_var', 'savanex_static')]
VOLUMES.append('kcs_asset_sentinel_production_uploads')
# Recovery credentials are provisioned separately. Never include the repository
# password, rclone configuration, SSH keys or ad-hoc credential handoff files.
ACTIVE = ('academy.env asset-api.env asset-db.env asset-deployment.env asset-migrate.env '
          'asset-nexus.env asset-orbit.env asset-secrets.json backup.env classroom.env '
          'classroom.yaml domains.env edupay-api.env edupay-db.env edusync-api.env '
          'edusync-db.env jury.env kitchen-api.env kitchen-db.env lessonplan.env '
          'nexus-api.env nexus-db.env orbit-api.env orbit-db.env savanex-api.env '
          'savanex-db.env sentinel-api.env sentinel-db.env').split()
CONF = [CONFIG / name for name in ACTIVE]
MiB = 1024**2
TMP = Path('/dev/shm/kcs-continuity')
os.umask(0o077)


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def write_json(dst, obj):
    tmp = dst.with_suffix('.new')
    with tmp.open('w') as f:
        json.dump(obj, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, dst)


def run(*args, out=sp.PIPE, timeout=2400):
    # Never put database URLs, passwords, user records or subprocess diagnostics
    # in system logs. The first command and action identify a failed step.
    result = sp.run([str(a) for a in args], stdout=out, stderr=sp.PIPE,
                    stdin=sp.DEVNULL, timeout=timeout)
    require(result.returncode == 0, str(args[0]) + ' failed (' + str(result.returncode) + ')')
    return (result.stdout or b'').decode().strip()


def secure(path):
    st = path.lstat()
    return stat.S_ISREG(st.st_mode) and st.st_uid == 0 and st.st_mode & 0o077 == 0


def remote_ready():
    if not DRIVE.is_file():
        return False
    require(secure(DRIVE), 'Google Drive configuration permissions')
    text = DRIVE.read_text()
    return ('[KCSRecovery]' in text and 'refresh_token' in text and
            re.search(r'^scope\s*=\s*drive\.file\s*$', text, re.M) is not None)


def restic(*args, cloud=False, out=sp.PIPE):
    require(secure(KEY), 'Repository key unavailable or unsafe permissions')
    if cloud:
        require(remote_ready(), 'Google Drive not authorized')
        os.environ['RCLONE_CONFIG'] = str(DRIVE)
    return run('restic', '--no-cache', '--password-file', KEY, '-r',
               CLOUD if cloud else REPO, *args, out=out, timeout=7200)


def init():
    PRIVATE.mkdir(mode=0o700, exist_ok=True)
    require(not PRIVATE.is_symlink() and PRIVATE.stat().st_uid == 0, 'Unexpected config owner')
    PRIVATE.chmod(0o700)
    if not KEY.exists():
        require(not REPO.exists() and not (STATE / 'last.json').exists(), 'Restore original key first')
        with KEY.open('x') as f:
            f.write(secrets.token_urlsafe(48) + '\n')
            f.flush()
            os.fsync(f.fileno())
    if not (REPO / 'config').is_file():
        require(not (STATE / 'last.json').exists(), 'Restore original repository first')
        restic('init', '--repository-version', '2')
    restic('cat', 'config', out=sp.DEVNULL)


def volume_paths():
    paths = []
    for name in VOLUMES:
        mount = Path(run('docker', 'volume', 'inspect', '--format', '{{.Mountpoint}}', name))
        require(mount.is_dir() and mount.resolve() == Path('/var/lib/docker/volumes') / name / '_data',
                'Missing or redirected volume ' + name)
        paths.append(mount)
    return paths


def validate_id(value):
    require(re.fullmatch('[a-f0-9]{64}', value), 'Use the complete recovery point ID')
    return value


def snapshots(cloud=False):
    return json.loads(restic('snapshots', '--json', '--host', HOST, '--tag', TAG, cloud=cloud))


def source_db(name, command, *params, out=sp.PIPE):
    return run('docker', 'exec', DB[name], 'sh', '-ec', command, 'backup', *params, out=out)


def db_names(name):
    result = source_db(name, 'exec psql -XAtq -U "$POSTGRES_USER" -d "$POSTGRES_DB" '
                       '-v ON_ERROR_STOP=1 -c "$1"',
                       "select datname from pg_database where datallowconn and not datistemplate "
                       "and datname <> 'postgres' order by datname").splitlines()
    require(result and all(re.fullmatch('[A-Za-z0-9_-]+', db) for db in result),
            'Review database inventory for ' + name)
    require(PRIMARY_DB[name] in result, 'Missing primary database for ' + name)
    return result


def check_tables(row, count):
    require(type(count) is int and count >= 0, 'Invalid table count')
    if row['database'] == PRIMARY_DB[row['service']]:
        require(count > 0, 'Empty primary database for ' + row['service'])
    if 'tables' in row:
        require(count == row['tables'], 'Restored table count mismatch for ' + row['service'])


PLANNER = ('profiles', 'lesson_plans', 'app_messages', 'curriculum_items')


def planner_export(folder):
    """Read only the four known application tables. Never follow redirects with an API key."""
    import http.client
    import urllib.parse
    config = {}
    for line in (CONFIG / 'lessonplan.env').read_text().splitlines():
        k, _, v = line.partition('=')
        if k.strip() in ('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'):
            config[k.strip()] = v.strip().strip('"').strip("'")
    url = urllib.parse.urlsplit(config['SUPABASE_URL'])
    require(url.scheme == 'https' and url.netloc == url.hostname and
            re.fullmatch('[a-z0-9]+[.]supabase[.]co', url.hostname), 'Unexpected Eduplanner origin')
    key = config['SUPABASE_SERVICE_ROLE_KEY']
    headers = {'apikey': key, 'Prefer': 'count=exact', 'Accept': 'application/json'}
    if key.startswith('eyJ'):
        headers['Authorization'] = 'Bearer ' + key
    stats = {}
    for table in PLANNER:
        seen = set()
        total = None
        file = folder / ('eduplanner-' + table + '.ndjson')
        with file.open('xb') as out:
            while total is None or len(seen) < total:
                client = http.client.HTTPSConnection(url.hostname, timeout=45)
                try:
                    client.request('GET', '/rest/v1/' + table + '?select=*&order=id.asc&limit=100&offset=' +
                                   str(len(seen)), headers=headers)
                    resp = client.getresponse()
                    require(resp.status in (200, 206), 'Eduplanner export failed ' + str(resp.status))
                    count = int(resp.getheader('Content-Range').split('/')[-1])
                    require(total is None or count == total, 'Eduplanner data changed during export')
                    total = count
                    rows = json.loads(resp.read())
                    require(isinstance(rows, list) and (rows or total == 0), 'Incomplete Eduplanner export')
                    for row in rows:
                        require(row['id'] not in seen, 'Duplicate Eduplanner record')
                        seen.add(row['id'])
                        out.write(json.dumps(row, separators=(',', ':')).encode() + b'\n')
                finally:
                    client.close()
        require(len(seen) == total, 'Unexpected Eduplanner row count')
        with file.open('rb') as src:
            stats[table] = {'records': total, 'sha256': hashlib.file_digest(src, 'sha256').hexdigest()}
    return stats


def verify_planner(folder, meta):
    for table, info in meta.get('eduplanner', {}).items():
        require(table in PLANNER, 'Unknown planner table')
        file = folder / ('eduplanner-' + table + '.ndjson')
        with file.open('rb') as src:
            require(hashlib.file_digest(src, 'sha256').hexdigest() == info['sha256'], 'Planner hash mismatch')
        with file.open('rb') as src:
            require(len({json.loads(line)['id'] for line in src}) == info['records'], 'Planner row mismatch')


def backup():
    require(shutil.disk_usage('/opt').free >= 5120 * MiB, 'Free space below 5 GiB')
    require(shutil.disk_usage('/dev/shm').free >= 1600 * MiB, 'Insufficient private working space')
    require(run('findmnt', '-n', '-o', 'FSTYPE', '-T', '/dev/shm') == 'tmpfs', 'Use tmpfs for exports')
    require(all(p.is_file() and not p.is_symlink() for p in CONF), 'Missing production configuration')
    paths = volume_paths() + CONF
    start = now()
    if TMP.exists():
        # The process lock is held. Recover only our own interrupted tmpfs exports.
        info = TMP.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o077,
                'Previous temporary export has unexpected ownership')
        stale = list(TMP.iterdir())
        require(all(secure(x) and re.fullmatch(r'(?:[a-z_]+--[A-Za-z0-9_-]+[.]dump|'
                    r'eduplanner-[a-z_]+[.]ndjson|inventory[.](?:json|new))', x.name)
                    for x in stale), 'Unexpected temporary export contents')
        for item in stale:
            item.unlink()
        TMP.rmdir()
    TMP.mkdir(mode=0o700)
    try:
        manifest = {'version': 2, 'created': start, 'databases': {}, 'volumes': VOLUMES,
                    'configuration': ACTIVE, 'external': ['Eduplanner / Supabase']}
        for name in DB:
            print('Export', name, flush=True)
            for db in db_names(name):
                row = {'service': name, 'database': db}
                count = int(source_db(name, 'exec psql -XAtq -U "$POSTGRES_USER" -d "$1" '
                                      '-v ON_ERROR_STOP=1 -c "$2"', db,
                                      'select count(*) from pg_stat_user_tables'))
                check_tables(row, count)
                file = TMP / (name + '--' + db + '.dump')
                with file.open('xb') as f:
                    source_db(name, 'exec pg_dump -Fc -Z 3 --no-owner --no-privileges '
                              '-U "$POSTGRES_USER" -d "$1"', db, out=f)
                run('pg_restore', '--list', file, out=sp.DEVNULL)
                with file.open('rb') as f:
                    digest = hashlib.file_digest(f, 'sha256').hexdigest()
                manifest['databases'][file.name] = {'service': name, 'database': db,
                                                    'tables': count, 'size': file.stat().st_size, 'sha256': digest}
        try:
            manifest['eduplanner'] = planner_export(TMP)
            manifest['external'] = ['Supabase Auth, platform settings and external storage']
        except Exception:
            for name in PLANNER:
                (TMP / ('eduplanner-' + name + '.ndjson')).unlink(missing_ok=True)
            print('WARNING Eduplanner external export unavailable', flush=True)
        write_json(TMP / 'inventory.json', manifest)
        print('Encrypt and verify', flush=True)
        result = restic('backup', '--host', HOST, '--tag', TAG, '--json', TMP, *paths)
        summary = json.loads(result.splitlines()[-1])
        sid = validate_id(summary['snapshot_id'])
        restic('check', '--read-data')
        verify(sid)
        info = {'id': sid, 'started': start, 'completed': now(),
                'databases': len(manifest['databases']), 'clusters': len(DB),
                'volumes': len(VOLUMES), 'eduplannerTables': len(manifest.get('eduplanner', {})), 'bytesAdded': summary['data_added']}
        write_json(STATE / 'last.json', info)
        print(json.dumps(info), flush=True)
    finally:
        shutil.rmtree(TMP)


def inventory(sid, cloud=False):
    obj = json.loads(restic('dump', validate_id(sid), TMP / 'inventory.json', cloud=cloud))
    require(set(obj['volumes']) == set(VOLUMES) and set(obj['configuration']) == set(ACTIVE),
            'Incomplete persistent data inventory')
    require({r['service'] for r in obj['databases'].values()} == set(DB), 'Incomplete database set')
    version = obj.get('version', 1)
    require(version in (1, 2), 'Unknown inventory version')
    for service, primary in PRIMARY_DB.items():
        require(service + '--' + primary + '.dump' in obj['databases'],
                'Missing primary database for ' + service)
    for name, row in obj['databases'].items():
        if version == 2:
            check_tables(row, row.get('tables'))
        require(re.fullmatch('[A-Za-z0-9_-]+[.]dump', name) and
                name == row['service'] + '--' + row['database'] + '.dump', 'Invalid dump reference')
    return obj


def verify(sid, cloud=False):
    meta = inventory(sid, cloud)
    entries = [json.loads(line) for line in restic('ls', '--json', sid, cloud=cloud).splitlines()]
    files = {row['path']: row for row in entries if 'path' in row}
    for p in CONF:
        require(files[str(p)]['type'] == 'file' and files[str(p)]['size'] > 0, 'Configuration incomplete')
    for vol in VOLUMES:
        require(files['/var/lib/docker/volumes/' + vol + '/_data']['type'] == 'dir', 'Volume absent')
    for name, row in meta['databases'].items():
        require(files[str(TMP / name)]['size'] == row['size'] > 0, 'Database export incomplete')
    return meta


def latest():
    return json.loads((STATE / 'last.json').read_text())


def mirror():
    info = latest()
    sid = validate_id(info['id'])
    verify(sid)
    require(time.time() - dt.datetime.fromisoformat(info['completed']).timestamp() <= 8 * 3600,
            'Latest local backup is stale')
    require(remote_ready(), 'Google Drive authorization required')
    os.environ['RCLONE_CONFIG'] = str(DRIVE)
    # Create only in our dedicated, empty folder. Never replace a remote repo.
    remote = CLOUD.removeprefix('rclone:')
    run('rclone', 'mkdir', remote)
    listing = run('rclone', 'lsf', '--max-depth', '1', remote)
    if not listing:
        restic('init', '--repository-version', '2', '--from-repo', REPO,
               '--from-password-file', KEY, '--copy-chunker-params', cloud=True)
    restic('copy', '--from-repo', REPO, '--from-password-file', KEY, sid, cloud=True)
    rows = [row for row in snapshots(cloud=True)
            if row.get('original') == sid or row['id'] == sid]
    require(rows, 'Remote snapshot unavailable')
    remote_id = rows[-1]['id']
    meta = verify(remote_id, cloud=True)
    require(meta == inventory(sid), 'Cloud inventory does not match')
    first = not (STATE / 'cloud.json').exists()
    if first or not (STATE / 'cloud-full.json').exists() or time.time() - (STATE / 'cloud-full.json').stat().st_mtime > 604800:
        restic('check', '--read-data', cloud=True)
        write_json(STATE / 'cloud-full.json', {'id':remote_id, 'completed':now()})
    else:
        restic('check', cloud=True)
    write_json(STATE / 'cloud.json', {'source': sid, 'id': remote_id, 'completed': now()})
    print('Cloud copy verified', remote_id)


def extract(sid, target, cloud=False):
    require('..' not in target.parts and target.is_absolute() and not target.exists() and
            target.parent.resolve(strict=True) == target.parent and
            not target.is_symlink(), 'Choose a new absolute directory under an existing private parent')
    require(target.parent.stat().st_uid == 0 and not target.parent.stat().st_mode & 0o022,
            'Use a root-owned, protected parent')
    require(not any(p == target or p in target.parents for p in
                    [BASE, Path('/var/lib/docker'), Path('/etc'), Path('/usr'), Path('/proc'), Path('/sys')]),
            'Recovery target must be separate from live files')
    meta = verify(sid, cloud)
    target.mkdir(mode=0o700)
    restic('restore', '--verify', sid, '--target', target, cloud=cloud)
    folder = target / TMP.relative_to('/')
    for name, row in meta['databases'].items():
        file = folder / name
        with file.open('rb') as f:
            require(hashlib.file_digest(f, 'sha256').hexdigest() == row['sha256'], 'Dump checksum mismatch')
        run('pg_restore', '--list', file, out=sp.DEVNULL)
    verify_planner(folder, meta)
    return folder, meta


def drill(sid, cloud=False):
    require(shutil.disk_usage('/dev/shm').free >= 1600 * MiB, 'Insufficient memory filesystem')
    result = {}
    with tempfile.TemporaryDirectory(prefix='kcs-drill-', dir='/dev/shm') as temp:
        folder, meta = extract(sid, Path(temp) / 'restored', cloud)
        # Only the disposable database receives SQL. No network, credentials,
        # source mounts, published ports, persistent DB volume or SMTP access.
        container = 'kcs-restore-check-' + secrets.token_hex(10)
        cid = run('docker', 'run', '--rm', '--pull=never', '-d', '--name', container,
                  '--network', 'none', '--cpus', '1.5', '--memory', '2500m',
                  '--security-opt', 'no-new-privileges', '--tmpfs',
                  '/var/lib/postgresql/data:rw,size=1900m', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust',
                  'postgres:16-alpine', '-c', 'fsync=off', '-c', 'listen_addresses=')
        try:
            for _ in range(60):
                if sp.run(['docker', 'exec', cid, 'pg_isready', '-U', 'postgres'],
                          stdout=sp.DEVNULL, stderr=sp.DEVNULL).returncode == 0:
                    # initdb uses a temporary postmaster before execing the final one.
                    if run('docker', 'exec', cid, 'cat', '/proc/1/comm') == 'postgres':
                        break
                time.sleep(1)
            else:
                raise RuntimeError('Isolated PostgreSQL startup failed')
            for name, row in meta['databases'].items():
                run('docker', 'exec', cid, 'createdb', '-U', 'postgres', '-T', 'template0', 'rehearsal')
                with (folder / name).open('rb') as dump:
                    code = sp.run(['docker', 'exec', '-i', cid, 'pg_restore', '--exit-on-error',
                                   '--no-owner', '--no-privileges', '-U', 'postgres', '-d', 'rehearsal'],
                                  stdin=dump, stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=1200).returncode
                require(code == 0, 'Isolated restore failed for ' + row['service'])
                count = int(run('docker', 'exec', cid, 'psql', '-XAtq', '-U', 'postgres',
                                '-d', 'rehearsal', '-c', 'select count(*) from pg_stat_user_tables'))
                check_tables(row, count)
                result[name] = count
                run('docker', 'exec', cid, 'dropdb', '-U', 'postgres', 'rehearsal')
                print('Verified', row['service'], count, 'tables', flush=True)
        finally:
            run('docker', 'rm', '-f', cid)
    write_json(STATE / ('cloud-drill.json' if cloud else 'drill.json'),
               {'id': sid, 'completed': now(), 'tableCounts': result, 'verifiedFiles': True})


def status():
    report = {'at': now(), 'freeMiB': shutil.disk_usage('/opt').free // MiB}
    warnings = []
    if report['freeMiB'] < 10240:
        warnings.append('CAPACITY')
    for part, hours in [('last', 8), ('cloud', 10), ('drill', 192), ('cloud-full', 192)]:
        path = STATE / (part + '.json')
        if not path.exists():
            warnings.append(part.upper() + '_MISSING')
            continue
        row = json.loads(path.read_text())
        report[part] = row
        age = time.time() - dt.datetime.fromisoformat(row['completed']).timestamp()
        if age > hours * 3600 or age < -300:
            warnings.append(part.upper() + '_STALE')
    if report.get('last', {}).get('eduplannerTables') != len(PLANNER):
        warnings.append('EDUPLANNER_INCOMPLETE')
    if 'last' in report:
        if not any(r['id'] == report['last']['id'] for r in snapshots()):
            warnings.append('SNAPSHOT_MISSING')
    report['alerts'] = warnings
    write_json(STATE / 'status.json', report)
    print(json.dumps(report))
    if warnings:
        print('KCS recovery alerts ' + ', '.join(warnings), file=sys.stderr)
        raise SystemExit(2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['init', 'backup', 'list', 'mirror', 'status',
                                            'drill', 'extract', 'maintain'])
    parser.add_argument('--id')
    parser.add_argument('--target', type=Path)
    parser.add_argument('--cloud', action='store_true')
    args = parser.parse_args()
    require(os.geteuid() == 0, 'Root required')
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.environ['GOMAXPROCS'] = '2'
    os.environ['GOMEMLIMIT'] = '450MiB'
    with (STATE / 'lock').open('a') as lock:
        # Mirror and audit wait briefly for a running local checkpoint.
        deadline = time.monotonic() + 900
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                require(time.monotonic() < deadline, 'Another backup is still running')
                time.sleep(5)
        if args.command == 'init':
            init()
        elif args.command == 'backup':
            backup()
        elif args.command == 'mirror':
            mirror()
        elif args.command == 'status':
            status()
        elif args.command == 'list':
            for row in snapshots(args.cloud):
                print(row['time'], row['id'])
        elif args.command == 'extract':
            require(args.target and args.id, 'Use --id and --target')
            extract(args.id, args.target, args.cloud)
        elif args.command == 'drill':
            sid = args.id or json.loads((STATE / ('cloud.json' if args.cloud else 'last.json')).read_text())['id']
            drill(sid, args.cloud)
        elif args.command == 'maintain':
            info = latest()
            require(time.time() - dt.datetime.fromisoformat(info['completed']).timestamp() < 8 * 3600,
                    'Local rotation postponed for stale snapshot')
            require((STATE / 'cloud.json').is_file() and
                    json.loads((STATE / 'cloud.json').read_text())['source'] == info['id'],
                    'Local rotation postponed until offsite copy verified')
            require((STATE / 'drill.json').is_file() and
                    time.time() - (STATE / 'drill.json').stat().st_mtime < 192 * 3600,
                    'Local rotation postponed until successful recovery rehearsal')
            restic('check')
            restic('forget', '--host', HOST, '--tag', TAG, '--group-by', 'host',
                   '--keep-last', '8', '--keep-daily', '30', '--keep-weekly', '12',
                   '--keep-monthly', '12', '--keep-yearly', 'unlimited', '--prune')


if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        print('KCS recovery task failed:', str(exc) if isinstance(exc, RuntimeError)
              else type(exc).__name__, file=sys.stderr)
        raise SystemExit(1)
