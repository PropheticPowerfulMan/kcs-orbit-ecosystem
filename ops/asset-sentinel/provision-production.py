#!/usr/bin/env python3
"""Prepare only Assets service secrets; existing application credentials are never copied."""
from pathlib import Path
import json,os,secrets,re
from urllib.parse import quote
if os.geteuid()!=0:raise SystemExit('Run with service-configuration privileges')
root=Path('/etc/kcs-orbit');root.mkdir(exist_ok=True)
def entry(path,name):
 for line in path.read_text().splitlines():
  if line.startswith(name+'='):return line.split('=',1)[1].strip().strip('"').strip("'")
 raise RuntimeError('Missing required institution setting')
org=entry(root/'nexus-api.env','KCS_ORBIT_ORGANIZATION_ID')
if not re.fullmatch(r'[A-Za-z0-9_-]{3,120}',org):raise RuntimeError('Review the canonical organisation reference')
control=root/'asset-secrets.json'
if not control.exists():
 data={'application':'KCS_ASSET_SENTINEL','version':1,'organization':org,'ownerPassword':secrets.token_urlsafe(36),'runtimePassword':secrets.token_urlsafe(36),'bridgeKey':secrets.token_urlsafe(48),'centralKey':secrets.token_urlsafe(48),'sessionKey':secrets.token_hex(32)}
 fd=os.open(control,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
 with os.fdopen(fd,'w')as out:json.dump(data,out)
data=json.loads(control.read_text())
if data.get('application')!='KCS_ASSET_SENTINEL' or data.get('organization')!=org:raise RuntimeError('Existing Assets configuration does not match this institution')
os.chmod(control,0o600)
def write(name,values):
 path=root/name
 text=''.join(k+'='+str(v)+'\n' for k,v in values.items())
 if path.exists() and path.read_text()!=text:raise RuntimeError('Refusing to overwrite an existing different Assets configuration: '+name)
 if not path.exists():
  fd=os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
  with os.fdopen(fd,'w')as out:out.write(text)
 os.chmod(path,0o600)
owner='postgresql://asset_owner:'+quote(data['ownerPassword'],safe='')+'@asset_db:5432/asset_sentinel?schema=public'
runtime='postgresql://asset_runtime:'+quote(data['runtimePassword'],safe='')+'@asset_db:5432/asset_sentinel?schema=public'
write('asset-db.env',{'POSTGRES_USER':'asset_owner','POSTGRES_DB':'asset_sentinel','POSTGRES_PASSWORD':data['ownerPassword']})
write('asset-migrate.env',{'DATABASE_URL':owner})
write('asset-api.env',{'NODE_ENV':'production','APP_ENV':'production','PORT':'4605','DATABASE_URL':runtime,'ASSET_PUBLIC_URL':'https://orbit-api.kinshasachristianschool.org/asset-sentinel/','NEXUS_API_URL':'http://nexus_api:5000','NEXUS_PUBLIC_URL':'https://kinshasachristianschool.org/','ASSET_INTEGRATION_KEY':data['bridgeKey'],'ASSET_ORGANIZATION_REF':org,'SESSION_ENCRYPTION_KEY':data['sessionKey'],'ASSET_STORAGE_ROOT':'/data/uploads','NEXUS_NOTIFICATION_RELAY':'true'})
# Activation remains an explicit deployment step after the dedicated database is ready.
flag='false'
if (root/'asset-nexus.env').exists():flag=entry(root/'asset-nexus.env','ASSET_SENTINEL_ENABLED')
write('asset-nexus.env',{'ASSET_SENTINEL_ENABLED':flag,'ASSET_SENTINEL_PUBLIC_URL':'https://orbit-api.kinshasachristianschool.org/asset-sentinel/','ASSET_SENTINEL_INTEGRATION_KEY':data['bridgeKey'],'ASSET_SENTINEL_ORBIT_API_KEY':data['centralKey']})
write('asset-orbit.env',{'KCS_ASSET_SENTINEL_INTEGRATION_KEY':data['centralKey']})
print(json.dumps({'application':'KCS_ASSET_SENTINEL','configured':True,'activation':flag,'existingAccountPasswordsChanged':False}))
