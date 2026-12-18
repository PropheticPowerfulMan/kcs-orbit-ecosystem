"""KCS production supervisor. Local-only socket with a fixed set of operations."""
import base64
import datetime as dt
import hashlib
import tarfile
import tempfile
import threading
import sys
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socketserver
import subprocess
import time

HOME = Path('/var/lib/kcs-vps-console')
BRIDGE = HOME / 'bridge'
STATE = Path('/opt/kcs-orbit/backups/continuity-state')
JOBS = {'backup': 'kcs-continuity-backup', 'drill': 'kcs-continuity-drill',
        'mirror': 'kcs-continuity-mirror', 'asset': 'kcs-asset-backup'}
PROJECTS = ('kcs-orbit-production', 'kcs-asset-sentinel-production')
GIB = 1024 ** 3
DAYS = 14


def run(*args, limit=6):
    return subprocess.run(args, check=True, capture_output=True, text=True, timeout=limit).stdout.strip()


def check(condition):
    if not condition:
        raise ValueError('guard')


def read(path, fallback=None):
    return json.loads(path.read_text()) if path.is_file() else fallback


def persist(path, item):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(item, separators=(',', ':')))
    tmp.replace(path)


def stamp(value):
    if not value:
        return 0
    return int(dt.datetime.fromisoformat(value).timestamp())


def timestamp(value):
    if not value or value == 'n/a':
        return 0
    return int(run('date', '--date', value, '+%s'))


def properties(unit, names):
    fields = run('systemctl', 'show', '--property='+names, unit)
    return dict(line.split('=', 1) for line in fields.splitlines() if '=' in line)


def backups():
    copies = {name: read(STATE / (name+'.json'), {}) for name in ('last','cloud','drill','cloud-full')}
    times = {key: stamp(value.get('completed')) for key, value in copies.items()}
    times.update(backup=times['last'], mirror=times['cloud'])
    jobs = []
    for key, unit in JOBS.items():
        job = properties(unit+'.service', 'ActiveState,Result,ExecMainExitTimestamp')
        timer = properties(unit+'.timer', 'ActiveState,NextElapseUSecRealtime')
        if key == 'asset':
            times[key] = timestamp(job.get('ExecMainExitTimestamp')) if job.get('Result') == 'success' else 0
        jobs.append(dict(id=key, enabled=timer.get('ActiveState') == 'active',
                         state=job['ActiveState'], result=job.get('Result', ''),
                         next=timestamp(timer.get('NextElapseUSecRealtime')), completed=times[key]))
    last = copies['last']
    # Match the actual recovery worker. An empty Drive profile is not an authorization.
    if '/opt/kcs-orbit/app/ops/backup' not in sys.path:
        sys.path.insert(0, '/opt/kcs-orbit/app/ops/backup')
    from continuity import remote_ready
    try:
        drive = remote_ready()
    except (RuntimeError,OSError):
        drive = False

    alerts = []
    for key, hours in [('last',8),('drill',192),('cloud',10),('cloud-full',192)]:
        if key.startswith('cloud') and not drive:
            continue
        if not 0 <= time.time()-times[key] < hours*3600:
            alerts.append(key.upper()+'_STALE')
    if drive and last.get('id') != copies['cloud'].get('source'):
        alerts.append('MIRROR_PENDING')
    if read(STATE / 'control-status.json', {}).get('alerts'):
        alerts.append('INTEGRITY')
    for alert in read(STATE/'status.json',{}).get('alerts', []):
        if alert in ('SNAPSHOT_MISSING','EDUPLANNER_INCOMPLETE','CAPACITY'):
            alerts.append(alert)
    return dict(jobs=jobs, drive=drive, alerts=alerts, verified=times['cloud-full'],
                db=last.get('databases',0), volumes=last.get('volumes',0))


def services():
    rows = []
    for project in PROJECTS:
        result = run('docker','ps','-a','--filter','label=com.docker.compose.project='+project,
                     '--format','{{.Names}}|{{.State}}|{{.HealthStatus}}')
        for line in result.splitlines():
            name,state,health = line.split('|')
            rows.append(dict(name=name.removeprefix(project+'-').removesuffix('-1'), state=state, health='' if health=='none' else health))
    check(rows)
    return sorted(rows,key=lambda r:r['name'])


def usage():
    def ticks():
        values=list(map(int,Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
        return sum(values), values[3]+values[4]
    total,idle=ticks()
    mem={key:int(data.split()[0])*1024 for key,data in
         (line.split(':',1) for line in Path('/proc/meminfo').read_text().splitlines())}
    space=shutil.disk_usage('/opt')
    time.sleep(.25)
    end,rest=ticks()
    return dict(at=int(time.time()),cpu=round(100*(1-(rest-idle)/max(1,end-total)),1),
                ram=round(100*(1-mem['MemAvailable']/mem['MemTotal']),1),
                disk=round(100*space.used/(space.used+space.free),1),
                total=space.total,free=space.free,memory=mem['MemTotal'])


def cache_rows():
    # Request only BuildKit metadata. No volume/image enumeration and no host path input.
    data=run('curl','--silent','--fail','--max-time','10','--unix-socket','/var/run/docker.sock',
             'http://localhost/system/df?type=build-cache',limit=12)
    return json.loads(data).get('BuildCache') or []


def eligible(rows, now):
    result={}
    for row in rows:
        if row.get('Type')!='regular' or row.get('Shared') is not False or row.get('InUse') is not False:
            continue
        if row.get('Mutable') or not re.fullmatch('[a-z0-9]{20,64}',row.get('ID','')):
            continue
        last,created=stamp(row.get('LastUsedAt')),stamp(row.get('CreatedAt'))
        if min(last,created)<=0 or max(last,created)>now-DAYS*86400 or row.get('Size',0)<=0:
            continue
        result[row['ID']]=(row['Size'],row['LastUsedAt'],row.get('UsageCount'))
    return result


def filter_id(ids):
    check(0<len(ids)<=30 and all(re.fullmatch('[a-z0-9]{20,64}',key) for key in ids))
    return ['--filter','type=regular','--filter','id~=^('+'|'.join(sorted(ids))+')$']


def inspect_cache():
    candidates=eligible(cache_rows(),time.time())
    if not candidates:
        return {}
    ids=sorted(candidates,key=lambda i:-candidates[i][0])[:30]
    output=run('docker','buildx','du','--builder','default','--format','{{json .}}',*filter_id(ids),limit=10)
    rows=[json.loads(line) for line in output.splitlines()]
    check(all(row['ID'] in ids for row in rows))
    return {row['ID']:candidates[row['ID']] for row in rows if row['Type']=='regular'
            and row['Reclaimable'] is True and row['Shared'] is False and row['Mutable'] is False}

def points():
    output=run('restic','--no-cache','--no-lock','--repo','/opt/kcs-orbit/backups/restic-v1',
               '--password-file','/etc/kcs-orbit/continuity/repo.key','snapshots','--json',
               '--host','kcs-production','--tag','kcs-v1',limit=12)
    return sorted([stamp(row['time']) for row in json.loads(output)],reverse=True)


REPO=Path('/opt/kcs-orbit/backups/restic-v1')


def private_copy(original, source_key, snapshot, target, phrase):
    """Only Restic decrypts the source. The portable repository has a new independent key."""
    check(re.fullmatch('[a-f0-9]{64}',snapshot))
    dest=target/'KCS-Restic'
    dest.mkdir(mode=0o700)
    fd=os.memfd_create('passphrase')
    try:
        os.write(fd,phrase+b'\n')
        def restic(*args):
            os.lseek(fd,0,0)
            subprocess.run(['restic','--no-cache','-r',str(dest),'--password-file','/proc/self/fd/'+str(fd),*args],
                           pass_fds=(fd,),timeout=3600,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        restic('init','--repository-version','2')
        restic('copy','--from-repo',str(original),'--from-password-file',str(source_key),snapshot)
        restic('check','--read-data')
    finally:
        os.close(fd)
    archive=target/'copy.tar'
    with tarfile.open(archive,'x') as out:
        out.add(dest,arcname='KCS-Restic')
    with archive.open('rb') as f:
        digest=hashlib.file_digest(f,'sha256').hexdigest()
    return dict(state='ready',at=int(time.time()),sha256=digest,size=archive.stat().st_size)


class Portable:
    def __init__(self):
        self.file=HOME/'portable.json'
        self.archive=BRIDGE/'copy.tar'
        self.state=read(self.file,dict(state='idle'))
        if self.state['state']=='running':
            self.update(dict(state='failed'))

    def update(self,item):
        persist(self.file,item)
        self.state=item

    def status(self):
        if self.state['state']=='ready' and (self.state['at']+86400<time.time() or not self.archive.is_file()):
            if self.archive.is_file() and not self.archive.is_symlink():
                self.archive.unlink()
            self.update(dict(state='idle'))
        return self.state

    def start(self,encoded):
        check(self.status()['state'] in ('idle','failed'))
        phrase=base64.b64decode(encoded,validate=True)
        value=phrase.decode('utf-8')
        check(20<=len(value)<=100 and value==value.strip() and all(ch not in value for ch in '\x00\n\r'))
        latest=read(STATE/'last.json')
        snap=stamp(latest['completed'])
        check(0<=time.time()-snap<=8*3600)
        check(shutil.disk_usage(HOME).free>=10*GIB)
        self.update(dict(state='running'))
        def worker():
            try:
                with tempfile.TemporaryDirectory(dir=HOME,prefix='portable-') as tmp:
                    target=Path(tmp)
                    info=private_copy(REPO,Path('/etc/kcs-orbit/continuity/repo.key'),latest['id'],target,phrase)
                    (target/'copy.tar').replace(self.archive)
                    self.update(dict(info,snapshot=snap))
            except Exception as error:
                print('Portable export failed',type(error).__name__,flush=True)
                self.update(dict(state='failed'))
        threading.Thread(target=worker,daemon=True).start()
        return dict(queued=True)


class Control:
    def __init__(self):
        self.info={}
        self.portable=Portable()
        self.started=0
        self.preview=None
        self.last_scan=0
        self.events=read(HOME/'events.json',[])
        self.history=read(HOME/'history.json',[])
        self.last_points=None
        self.points=[]

    def sample(self):
        self.portable.status()
        update=usage()
        update.update(backups())
        update['services']=services()
        now=update['at']
        if len(update['services'])<31:
            update['alerts'].append('SERVICE_MISSING')
        last=update['jobs'][0]['completed']
        if self.last_points!=last or not self.points:
            try:
                self.points=points()
                self.last_points=last
            except Exception:
                update['alerts'].append('INDEX_UNAVAILABLE')
        update['points']=self.points
        self.history=[p for p in self.history if now-86400<p['at']<now][-1439:]
        self.history.append({k:update[k] for k in ('at','cpu','ram','disk')})
        persist(HOME/'history.json',self.history)
        self.info=update

    def preflight(self):
        check(self.portable.status()['state']!='running')
        check(0<=time.time()-self.info['at']<=180)
        snapshot=backups()
        check(all(job['state'] in ('inactive','failed') for job in snapshot['jobs']))
        check(properties('kcs-continuity-maintain.service','ActiveState')['ActiveState'] in ('inactive','failed'))
        return snapshot

    def event(self,action,result,amount=0):
        self.events=[dict(at=int(time.time()),action=action,result=result,bytes=amount)]+self.events[:19]
        persist(HOME/'events.json',self.events)

    def handle(self,line):
        if line=='status':
            check(self.info)
            return dict(self.info,history=self.history,events=self.events,portable=self.portable.status())
        if line=='preview':
            check(time.time()-self.last_scan>=10)
            self.preflight()
            self.last_scan=time.time()
            self.preview=None
            items=inspect_cache()
            token=secrets.token_hex(24)
            self.preview=(token,time.monotonic()+180,items)
            return dict(count=len(items),bytes=sum(value[0] for value in items.values()),nonce=token)
        check(time.time()-self.started>=60)
        if line.startswith('portable:'):
            self.preflight()
            result=self.portable.start(line[9:])
            self.started=time.time()
            return result
        if line in JOBS:
            report=self.preflight()
            if line=='mirror':
                check(report['drive'] and report['jobs'][0]['completed']>0)
            if line=='drill':
                check(report['jobs'][0]['completed']>0)
            check(shutil.disk_usage('/opt').free>=5*GIB)
            self.started=time.time()
            run('systemctl','start','--no-block',JOBS[line]+'.service')
            self.event(line,'queued')
            for job in self.info.get('jobs',[]):
                if job['id']==line:
                    job['state']='activating'
            return dict(queued=True)
        check(re.fullmatch('clean:[a-f0-9]{48}',line) and self.preview)
        token,expires,items=self.preview
        self.preview=None
        check(secrets.compare_digest(line[6:],token) and time.monotonic()<expires and items)
        report=self.preflight()
        check(0<=time.time()-report['jobs'][0]['completed']<8*3600)
        check('INTEGRITY' not in report['alerts'] and 'SNAPSHOT_MISSING' not in report['alerts'])
        live=services()
        check(len(live)>=31 and all(r['state']=='running' and r['health'] in ('','healthy') for r in live))
        check(items==inspect_cache())
        self.started=time.time()
        free=shutil.disk_usage('/opt').free
        # Exact bounded ID set, checked by buildx du with the same selector. No broad fallback.
        run('docker','buildx','prune','--builder','default','--force',
            *filter_id(items),'--filter','until=336h',limit=25)
        remaining={r['ID'] for r in cache_rows()}
        removed=sum(v[0] for k,v in items.items() if k not in remaining)
        amount=max(0,min(removed,shutil.disk_usage('/opt').free-free))
        self.event('clean','done',amount)
        return dict(bytes=amount)


class Request(socketserver.StreamRequestHandler):
    timeout=3

    def handle(self):
        action=''
        try:
            line=self.rfile.readline(700)
            check(line.endswith(b'\n') and len(line)<700)
            action=line[:-1].decode('ascii')
            result=dict(ok=True,data=self.server.control.handle(action))
        except Exception as error:
            print('Request refused',type(error).__name__,flush=True)
            result=dict(ok=False)
        self.wfile.write(json.dumps(result,separators=(',',':')).encode())


def main():
    os.umask(0o077)
    BRIDGE.mkdir(exist_ok=True,mode=0o700)
    path=BRIDGE/'agent.sock'
    if path.is_socket():
        path.unlink()
    with socketserver.UnixStreamServer(str(path),Request) as server:
        server.timeout=1
        server.control=Control()
        deadline=0
        while True:
            if time.monotonic()>=deadline:
                deadline=time.monotonic()+60
                try:
                    server.control.sample()
                except Exception as error:
                    print('Sample unavailable',type(error).__name__,flush=True)
            server.handle_request()


if __name__=='__main__':
    main()
