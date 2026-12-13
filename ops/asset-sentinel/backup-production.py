#!/usr/bin/env python3
"""Encrypted, verified backup of the independent Assets database and uploads only."""
from pathlib import Path
import subprocess,os,tarfile,tempfile,hashlib,json,datetime
os.umask(0o077)
root=Path('/opt/kcs-orbit/backups/asset-sentinel');root.mkdir(parents=True,exist_ok=True)
key=Path('/etc/kcs-orbit/asset-backup.agekey')
if not key.exists():subprocess.run(['age-keygen','-o',str(key)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
key.chmod(0o600)
recipient=subprocess.check_output(['age-keygen','-y',str(key)],text=True).strip()
stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
target=root/(stamp+'.tar.age')
with tempfile.TemporaryDirectory(prefix='asset-backup-',dir=str(root)) as temp:
 work=Path(temp)
 with (work/'asset_sentinel.dump').open('wb') as out:
  subprocess.run(['docker','exec','kcs-asset-db-production','sh','-c','exec pg_dump -Fc --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],check=True,stdout=out)
 subprocess.run(['pg_restore','--list',str(work/'asset_sentinel.dump')],check=True,stdout=subprocess.DEVNULL)
 mount=json.loads(subprocess.check_output(['docker','volume','inspect','kcs_asset_sentinel_production_uploads'],text=True))[0]['Mountpoint']
 with tarfile.open(work/'uploads.tar.gz','w:gz') as archive:archive.add(mount,arcname='uploads',recursive=True)
 (work/'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n' for p in [work/'asset_sentinel.dump',work/'uploads.tar.gz']))
 with tarfile.open(work/'service-config.tar.gz','w:gz') as config:
  for name in ['asset-db.env','asset-migrate.env','asset-api.env','asset-nexus.env','asset-orbit.env','asset-secrets.json']:
   config.add('/etc/kcs-orbit/'+name,arcname=name)
 (work/'metadata.json').write_text(json.dumps({'application':'KCS_ASSET_SENTINEL','createdAt':stamp,'offsiteConfigured':False}))
 archive=work/'backup.tar'
 with tarfile.open(archive,'w') as out:
  for p in work.iterdir():
   if p!=archive:out.add(p,arcname=p.name)
 subprocess.run(['age','-r',recipient,'-o',str(target),str(archive)],check=True)
 subprocess.run(['age','-d','-i',str(key),'-o',str(work/'verify.tar'),str(target)],check=True)
 assert hashlib.sha256(archive.read_bytes()).digest()==hashlib.sha256((work/'verify.tar').read_bytes()).digest()
(target.with_suffix(target.suffix+'.sha256')).write_text(hashlib.sha256(target.read_bytes()).hexdigest()+'  '+target.name+'\n')
print(json.dumps({'encrypted':True,'verified':True,'archive':str(target),'offsiteConfigured':False}))
