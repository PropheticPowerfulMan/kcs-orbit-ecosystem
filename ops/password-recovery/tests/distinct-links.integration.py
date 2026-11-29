from pathlib import Path
import json,subprocess,urllib.request,urllib.error,concurrent.futures,email.policy,email.parser,re,time,secrets,hashlib,urllib.parse
import os
q=Path(os.environ['KCS_RECOVERY_QA_DIR'])
assert q.resolve().is_relative_to(Path('/opt/kcs-orbit/staging')), 'Staging evidence directory required'
def base(app,port):
 d=json.loads(subprocess.run(['docker','inspect','kcs-recovery-'+app+'-api-20261129'],capture_output=True,text=True,check=True).stdout)[0]
 return 'http://'+d['NetworkSettings']['Networks']['kcs-jury-staging-20261125']['IPAddress']+':'+str(port)+'/api'
def post(url,path,data):
 req=urllib.request.Request(url+path,data=json.dumps(data).encode(),headers={'Content-Type':'application/json'})
 try:
  with urllib.request.urlopen(req,timeout=30)as r:return r.status,json.load(r)
 except urllib.error.HTTPError as e:
  try:body=json.load(e)
  except:body={}
  return e.code,body

def snapshot(app):
 if app=='kitchen':script="const{PrismaClient}=require('@prisma/client'),c=require('crypto');const p=new PrismaClient();Promise.all([p.kitchenManagerCredential.findMany({select:{id:true,passwordHash:true,version:true}}),p.kitchenCashierAccount.findMany({select:{id:true,passwordHash:true,version:true}})]).then(x=>console.log(JSON.stringify(x.map(rows=>rows.map(r=>({...r,passwordHash:c.createHash('sha256').update(r.passwordHash).digest('hex')})))))).finally(()=>p.$disconnect())";cwd='/app'
 else:script="const{PrismaClient}=require('@prisma/client'),c=require('crypto');const p=new PrismaClient();p.user.findMany({orderBy:{email:'asc'},select:{id:true,passwordHash:true,mustChangePassword:true}}).then(x=>console.log(JSON.stringify(x.map(r=>({...r,passwordHash:c.createHash('sha256').update(r.passwordHash).digest('hex')}))))).finally(()=>p.$disconnect())";cwd='/workspace/EduPay Smart System/apps/api'
 r=subprocess.run(['docker','exec','-w',cwd,'kcs-recovery-'+app+'-api-20261129','node','-e',script],capture_output=True,text=True,check=True);return json.loads(r.stdout)
def captured(before,key):
 for _ in range(100):
  files=sorted(set((q/'mail').glob('*.eml'))-before,key=lambda p:p.stat().st_mtime,reverse=True)
  for file in files:
   msg=email.parser.BytesParser(policy=email.policy.default).parsebytes(file.read_bytes());body='\n'.join(part.get_content()for part in msg.walk()if part.get_content_type()=='text/plain');match=re.search(key+r'=([A-Za-z0-9_.-]+)',body)
   if match:return urllib.parse.unquote(match.group(1))
  time.sleep(.1)
 raise AssertionError('No local recovery email received')

results=[]
for app,port,scope in [('nexus',5000,'NEXUS'),('nexus',5000,'KCS_SENTINEL'),('edupay',4000,'EDUPAY')]:
 url=base(app,port)
 node="""const fs=require('fs'),crypto=require('crypto'),{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const scope=process.argv[1];const name=new URL(process.env.DATABASE_URL).pathname;if(!['/recovery_stage_20261129','/recovery_edupay_20261129'].includes(name))throw Error('QA only');const user=await p.user.findFirst({where:{email:scope==='EDUPAY'?'primary@edupay.recovery.invalid':'teacher@recovery.invalid'}});const tokens=[crypto.randomBytes(32).toString('base64url'),crypto.randomBytes(32).toString('base64url')];const digest=v=>crypto.createHash('sha256').update(v).digest('hex');for(const raw of tokens){if(scope==='KCS_SENTINEL'){const cred=await p.applicationCredential.findUnique({where:{application_userId:{application:scope,userId:user.id}}});await p.applicationPasswordResetToken.create({data:{credentialId:cred.id,credentialVersion:cred.version,tokenHash:digest(raw),expiresAt:new Date(Date.now()+1800000)}})}else await p.passwordResetToken.create({data:{userId:user.id,tokenHash:digest(scope==='EDUPAY'?raw+':'+user.id+':'+user.passwordHash:raw),expiresAt:new Date(Date.now()+1800000)}})}console.log(JSON.stringify({tokens,email:user.email}))})().finally(()=>p.$disconnect())"""
 cwd='/workspace/KCS Nexus/backend'if app=='nexus'else'/workspace/EduPay Smart System/apps/api'
 r=subprocess.run(['docker','exec','-w',cwd,'kcs-recovery-'+app+'-api-20261129','node','-e',node,scope],capture_output=True,text=True,check=True);fixture=json.loads(r.stdout)
 def reset(token):
  password=secrets.token_urlsafe(24)+'!9Zq'
  path='/auth/application/reset-password'if scope=='KCS_SENTINEL'else'/auth/reset-password'
  data={'token':token,**({'identifier':fixture['email'],'newPassword':password}if app=='edupay'else{'password':password})}
  if scope=='KCS_SENTINEL':data['application']=scope
  return post(url,path,data)[0]
 with concurrent.futures.ThreadPoolExecutor(max_workers=2)as pool:statuses=list(pool.map(reset,fixture['tokens']))
 assert statuses.count(200)==1 and statuses.count(400)==1,(scope,statuses)
 results.append({'scope':scope,'distinctConcurrentTokens':statuses,'noDeadlock':True});print(json.dumps(results[-1]),flush=True)
(q/'distinct-token-results.json').write_text(json.dumps(results,indent=2))
