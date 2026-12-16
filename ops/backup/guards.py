#!/usr/bin/env python3
"""Local integrity and uptime checks for the two production Compose projects."""
import hashlib
import json
import os
from pathlib import Path
import stat
import sys

from continuity import BASE, CONFIG, CONF, DRIVE, KEY, STATE, now, require, run, secure, write_json

PROJECTS = ('kcs-orbit-production', 'kcs-asset-sentinel-production')
TRACK = [BASE / 'app/ops/production' / f for f in ('Caddyfile', 'compose.yml', 'web_route_guard.py')]
TRACK += sorted((BASE / 'app/ops/backup').glob('*.py'))
TRACK += sorted(Path('/etc/systemd/system').glob('kcs-continuity-*.*'))
BASELINE = STATE / 'control-baseline.json'


def runtime():
    result = {}
    for project in PROJECTS:
        ids = run('docker', 'ps', '--all', '--quiet', '--filter', 'label=com.docker.compose.project=' + project).split()
        require(ids, 'Missing production project')
        # Request only specific metadata, excluding environment, arguments and logs.
        columns = ['.Name', '.State.Status', '.HostConfig.Privileged', '.HostConfig.ReadonlyRootfs',
                   '.HostConfig.SecurityOpt', '.HostConfig.CapDrop', '.HostConfig.CapAdd']
        fmt = '|'.join('{{json ' + key + '}}' for key in columns)
        fmt += '|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}'
        for line in run('docker', 'inspect', '--format', fmt, *ids).splitlines():
            parts = line.split('|')
            name, state, privileged, ro, opts, drop, add = map(json.loads, parts[:-1])
            result[name.lstrip('/')] = {
                'ready': state == 'running' and parts[-1] in ('none', 'healthy'),
                'privileged': privileged, 'readonly': ro,
                'noNewPrivileges': any(item in ['no-new-privileges', 'no-new-privileges:true']
                                       for item in (opts or [])),
                'dropped': sorted(drop or []), 'added': sorted(add or [])}
    return result


def baseline(rows):
    return {'services': {k: {field: val for field, val in row.items() if field != 'ready'}
                         for k, row in rows.items()},
            'files': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in TRACK}}


def inspect(rows, reference):
    issues = []
    for name, row in rows.items():
        if not row['ready']:
            issues.append('SERVICE_HEALTH ' + name)
        if row['privileged']:
            issues.append('PRIVILEGED ' + name)
    current = baseline(rows)
    for part in ('services', 'files'):
        for key in set(current[part]) | set(reference[part]):
            if current[part].get(key) != reference[part].get(key):
                issues.append('DRIFT ' + key)
    for path in CONF + [KEY] + ([DRIVE] if DRIVE.exists() else []):
        if not path.exists() or not secure(path):
            issues.append('RESTRICT_FILE ' + path.name)
    for path in (CONFIG / 'continuity', STATE, BASE / 'backups'):
        info = path.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid or info.st_mode & 0o077:
            issues.append('RESTRICT_DIRECTORY ' + path.name)
    return sorted(issues)


TIMERS = ('backup', 'mirror', 'drill', 'maintain', 'status', 'guards', 'routes')


def timer_alerts():
    issues = []
    for name in TIMERS:
        unit = 'kcs-continuity-' + name + '.timer'
        result = run('systemctl', 'show', '-p', 'ActiveState', '-p', 'UnitFileState', unit)
        if not {'ActiveState=active', 'UnitFileState=enabled'}.issubset(result.splitlines()):
            issues.append('TIMER_INACTIVE ' + name)
    if run('systemctl', 'show', '-p', 'Result', 'kcs-continuity-routes.service').strip() != 'Result=success':
        issues.append('WEB_ROUTE_CHECK_FAILED')
    return issues


def main():
    require(os.geteuid() == 0, 'root required')
    rows = runtime()
    if sys.argv[1:] == ['--record-reviewed-baseline']:
        require(all(row['ready'] and not row['privileged'] for row in rows.values()), 'Review service health first')
        write_json(BASELINE, baseline(rows))
    else:
        require(len(sys.argv) == 1, 'Unknown action')
    alerts = inspect(rows, json.loads(BASELINE.read_text())) + timer_alerts()
    report = {'time': now(), 'services': len(rows), 'healthy': sum(v['ready'] for v in rows.values()),
              'privileged': sum(v['privileged'] for v in rows.values()),
              'noNewPrivileges': sum(v['noNewPrivileges'] for v in rows.values()),
              'readOnlyRoot': sum(v['readonly'] for v in rows.values()), 'alerts': alerts}
    write_json(STATE / 'control-status.json', report)
    print(json.dumps(report))
    if alerts:
        sys.exit(2)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('Control audit unavailable:', type(exc).__name__, file=sys.stderr)
        sys.exit(1)
