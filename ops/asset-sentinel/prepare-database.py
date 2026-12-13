#!/usr/bin/env python3
"""Initialise only the dedicated Assets database and storage. Never reset a database."""
from pathlib import Path
import json,os,re,subprocess,sys
root=Path(__file__).resolve().parents[2]
image=sys.argv[1] if len(sys.argv)>1 else ''
if not re.fullmatch(r'kcs/asset-sentinel:[A-Za-z0-9._-]+',image):raise SystemExit('Provide the tested Assets image')
config=Path('/etc/kcs-orbit/asset-secrets.json')
secrets=json.loads(config.read_text())
if secrets.get('application')!='KCS_ASSET_SENTINEL':raise SystemExit('Wrong application configuration')
dep=Path('/etc/kcs-orbit/asset-deployment.env')
dep.write_text('ASSET_SENTINEL_IMAGE='+image+'\n');dep.chmod(0o600)
compose=['docker','compose','--env-file',str(dep),'-f',str(root/'ops/asset-sentinel/compose.production.yml')]
def run(args,**kw):
 result=subprocess.run(args,capture_output=True,text=True,**kw)
 if result.returncode:raise RuntimeError('Assets infrastructure operation failed: '+result.stderr[-700:])
 return result.stdout
old=subprocess.run(['docker','inspect','kcs-asset-db-production'],capture_output=True,text=True)
if old.returncode==0:
 labels=json.loads(old.stdout)[0]['Config']['Labels']
 if labels.get('kcs.application')!='KCS_ASSET_SENTINEL':raise SystemExit('Refusing an unrelated database container')
run(compose+['config','--quiet'])
run(compose+['up','-d','--no-deps','--wait','--wait-timeout','180','asset_db'])
run(compose+['--profile','migration','run','--rm','--no-deps','asset_migrate'])
password=secrets['runtimePassword']
if not re.fullmatch(r'[A-Za-z0-9_-]{40,80}',password):raise SystemExit('Unexpected service credential format')
sql="""DO $$ BEGIN IF current_database()<>'asset_sentinel' THEN RAISE EXCEPTION 'Wrong target database'; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='asset_runtime') THEN CREATE ROLE asset_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '__PASSWORD__'; END IF; END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE asset_sentinel TO asset_runtime;
GRANT USAGE ON SCHEMA public TO asset_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO asset_runtime;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO asset_runtime;
REVOKE ALL ON "_prisma_migrations" FROM asset_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON "AuditEvent" FROM asset_runtime;
SELECT 'audit_update_allowed='||has_table_privilege('asset_runtime','"AuditEvent"','UPDATE')::text;
""".replace('__PASSWORD__',password)
psql=['docker','exec','-i','kcs-asset-db-production','sh','-c','exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"']
out=run(psql,input=sql)
if 'audit_update_allowed=false' not in out:raise RuntimeError('Audit runtime protection was not confirmed')
volume='kcs_asset_sentinel_production_uploads'
probe=subprocess.run(['docker','volume','inspect',volume],capture_output=True,text=True)
if probe.returncode==0:
 labels=json.loads(probe.stdout)[0].get('Labels')or{}
 if labels.get('com.docker.compose.project')!='kcs-asset-sentinel-production':raise RuntimeError('Refusing an unrelated upload volume')
else:
 run(['docker','volume','create','--label','com.docker.compose.project=kcs-asset-sentinel-production','--label','com.docker.compose.volume=asset_uploads','--label','kcs.application=KCS_ASSET_SENTINEL',volume])
run(['docker','run','--rm','--network','none','--user','0:0','-v',volume+':/data/uploads',image,'node','-e',"const f=require('fs');f.chownSync('/data/uploads',1000,1000);f.chmodSync('/data/uploads',0o700)"])
print(json.dumps({'application':'KCS_ASSET_SENTINEL','schemaMigrated':True,'runtimeSuperuser':False,'runtimeCanRewriteAudit':False,'sharedSchoolDatabasesChanged':False}))
