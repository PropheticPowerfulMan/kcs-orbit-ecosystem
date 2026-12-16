"""Check KCS routes through local TLS ingress with no login attempt or redirect.

The default mode gates deployments and never changes a service. The systemd
timer uses --monitor for a rate-limited recovery of a confirmed proxy outage.
"""
import argparse
import json
import subprocess
import time
from pathlib import Path

STATE = Path('/var/lib/kcs-web-routes')
DOMAIN = 'kinshasachristianschool.org'
# Public route, expected anonymous response, direct service health URL.
ROUTES = {
    'nexus': (DOMAIN + '/api/auth/me', 401, 'http://nexus_api:5000/health'),
    'savanex': ('savanex.' + DOMAIN + '/api/health/', 200, 'http://savanex_api:8000/api/health/'),
}


def succeeds(*args):
    try:
        return subprocess.run(args, timeout=5, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, check=False).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def probe(name):
    route, expected, _ = ROUTES[name]
    host = route.split('/')[0]
    result = subprocess.run([
        'curl', '-q', '--silent', '--noproxy', '*', '--max-time', '5', '--connect-timeout', '2',
        '--resolve', host + ':443:127.0.0.1', '--output', '/dev/null',
        '--write-out', '%{http_code} %{content_type}', 'https://' + route,
    ], capture_output=True, text=True, timeout=7, check=False)
    status, _, mime = result.stdout.partition(' ')
    if result.returncode:
        return 'transport'
    if status == str(expected) and mime.split(';')[0].lower() == 'application/json':
        return 'ok'
    return status if status != str(expected) else 'unexpected-response'


def repairable(name):
    cmd = ['docker', 'exec', 'kcs-orbit-production-' + name + '_web-1']
    # Never reload on a database/API outage, a broken ingress or a bad config.
    wget = ['wget', '-q', '-T', '2', '--spider']
    # Use the virtual host expected by the API, just like the local readiness route.
    host = 'api-savanex.' + DOMAIN if name == 'savanex' else '127.0.0.1'
    return (succeeds(*cmd, *wget, '--header=Host: ' + host, ROUTES[name][2])
            and not succeeds(*cmd, *wget, 'http://127.0.0.1/_kcs_api_ready')
            and succeeds(*cmd, 'nginx', '-t'))


def persist(path, record):
    tmp = path.with_suffix('.new')
    tmp.write_text(json.dumps(record) + '\n')
    tmp.replace(path)


def monitor(name):
    path = STATE / (name + '.json')
    record = json.loads(path.read_text()) if path.exists() else {}
    status = probe(name)
    now = int(time.time())
    # A single timeout, maintenance or an authentication rejection cannot trigger a reload.
    gateway = ('502', '504')
    previous = record.get('status')
    consecutive = previous in gateway and 30 <= now - record.get('time', 0) <= 150
    record.update(time=now, status=status)
    persist(path, record)
    if (status in gateway and consecutive and not record.get('attempted')
            and now - record.get('last_reload', 0) >= 3600 and repairable(name)):
        record.update(attempted=True, last_reload=now)
        persist(path, record)
        print(name, 'upstream unreachable, requesting one graceful nginx reload', flush=True)
        if succeeds('docker', 'exec', 'kcs-orbit-production-' + name + '_web-1', 'nginx', '-s', 'reload'):
            time.sleep(2)
            status = probe(name)
    if status == 'ok':
        record['attempted'] = False
    record['status'] = status
    persist(path, record)
    if status != 'ok' or previous != 'ok':
        print(name, 'route', status)
    return status == 'ok'


def verify(name):
    for attempt in range(6):
        if attempt:
            time.sleep(3)
        status = probe(name)
        if status == 'ok':
            print(name, 'route verified')
            return True
    print(name, 'route check failed', status)
    return False


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--monitor', action='store_true')
    parser.add_argument('service', nargs='?', choices=sorted(ROUTES))
    args = parser.parse_args()
    check = monitor if args.monitor else verify
    names = [args.service] if args.service else ROUTES
    results = [check(n) for n in names]
    raise SystemExit(0 if all(results) else 1)
