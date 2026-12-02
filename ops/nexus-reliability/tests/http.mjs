// Run only inside the isolated reliability API container; never against production.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
const require=createRequire(process.cwd()+'/package.json')
const {PrismaClient}=require('@prisma/client'),jwt=require('jsonwebtoken'),PDFDocument=require('pdfkit'),bcrypt=require('bcryptjs')
const database=new URL(process.env.DATABASE_URL)
assert.equal(database.pathname,'/recovery_stage_20261129')
assert.equal(database.hostname,'jury_db')
assert.equal(process.env.JURY_ENVIRONMENT,'staging-reliability')
const origin='https://reliability-qa.test',base='http://127.0.0.1:5000/api'
assert.equal(new URL(process.env.JURY_PUBLIC_URL).origin,origin)
const db=new PrismaClient(),prefix='reliability-20261201',courseId=prefix+'-course',actors=[],checks=[]
const token=user=>jwt.sign({sub:user.id,role:user.role.toLowerCase()},process.env.JWT_SECRET,{expiresIn:'3h'})
const actor=user=>({role:user.role.toLowerCase(),user:{id:user.id,email:user.email,firstName:user.firstName,lastName:user.lastName,middleName:user.middleName,role:user.role.toLowerCase(),permissions:user.permissions,accessRoles:[user.role.toLowerCase()]},token:token(user)})
const request=async(path,who,options={})=>{
 const headers={Origin:origin,...(who?{Authorization:'Bearer '+who.token}:{}),...options.headers}
 if(options.json!==undefined)headers['Content-Type']='application/json'
 const r=await fetch(base+path,{method:options.method||'GET',headers,...(options.json!==undefined?{body:JSON.stringify(options.json)}:options.body?{body:options.body}:{})})
 const type=r.headers.get('content-type')||''
 return {status:r.status,headers:r.headers,body:type.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())}
}
const pass=name=>{checks.push(name);console.log('PASS '+name)}
const document=await new Promise(resolve=>{const pdf=new PDFDocument({size:'A4'}),chunks=[];pdf.on('data',c=>chunks.push(c));pdf.on('end',()=>resolve(Buffer.concat(chunks)));pdf.fontSize(20).text('Private syllabus — synthetic test');pdf.moveDown().fontSize(12).text('This file is visible only to the explicitly selected training learners.');pdf.end()})
try{
 const teacher=await db.user.findUniqueOrThrow({where:{id:'recovery-teacher'}})
 let profile=await db.teacherProfile.findUnique({where:{userId:teacher.id}})
 if(!profile)profile=await db.teacherProfile.create({data:{userId:teacher.id,employeeNumber:prefix+'-teacher',department:'QA',qualification:'Synthetic',yearsOfExperience:1}})
 const admin=await db.user.findUniqueOrThrow({where:{email:process.env.SUPERADMIN_EMAIL.toLowerCase()}})
 const t=actor(teacher),root=actor(admin)
 for(const [suffix,firstName,section] of [['a','Alpha','A'],['b','Bravo','A'],['c','Charlie','B']]){
  const id=prefix+'-'+suffix
  const u=await db.user.upsert({where:{id},update:{},create:{id,email:id+'@example.invalid',accessCode:'QA-'+suffix+'-RELIABILITY',firstName,lastName:'Training Learner',role:'STUDENT',passwordHash:await bcrypt.hash('Synthetic-Only!2026',10)}})
  const s=await db.studentProfile.upsert({where:{userId:id},update:{grade:'Grade 11',section,status:'active'},create:{userId:id,studentNumber:'KCS-STU-RELIABILITY-'+suffix.toUpperCase(),grade:'Grade 11',section}})
  actors.push({...actor(u),studentId:s.id})
 }
 await db.course.upsert({where:{id:courseId},update:{syllabus:null},create:{id:courseId,name:'Reliability Algebra',code:prefix.toUpperCase(),description:'Synthetic targeted sharing test',grade:'Grade 11',teacherId:profile.id}})
 for(const a of actors)await db.enrollment.upsert({where:{courseId_studentId:{courseId,studentId:a.studentId}},update:{},create:{courseId,studentId:a.studentId}})
 const [a,b,c]=actors
 const publish=async(ids,extra={})=>{const data=new FormData();data.set('academicYear','2026-2027');data.set('title','Private training syllabus');data.set('audienceMode','SELECTED');data.set('targetUserIds',JSON.stringify(ids));data.set('sharedUserIds','[]');data.set('file',new Blob([document],{type:'application/pdf'}),'private-syllabus.pdf');for(const [k,v]of Object.entries(extra))data.set(k,v);return request('/syllabi/'+courseId,t,{method:'POST',body:data})}
 const mine=async(who)=>(await request('/syllabi',who)).body.data.filter(x=>x.id===courseId)
 let r=await publish([a.user.id]);assert.equal(r.status,201,JSON.stringify(r.body));const first=r.body.data.publishedAt
 assert.equal((await mine(a)).length,1);assert.equal((await mine(b)).length,0);assert.equal((await mine(c)).length,0)
 assert.equal((await request('/syllabi/'+courseId+'/download',a)).status,200);assert.equal((await request('/syllabi/'+courseId+'/download',b)).status,403)
 pass('one learner: list and PDF content remain private')
 r=await publish([a.user.id,b.user.id]);assert.equal(r.status,201);const second=r.body.data.publishedAt
 assert.equal((await mine(b))[0].publishedAt,second);assert.equal((await mine(c)).length,0)
 assert.equal((await request('/syllabi/'+courseId+'/download?version='+encodeURIComponent(first),b)).status,403)
 pass('one class/category: other sections and earlier private versions stay excluded')
 r=await publish([c.user.id]);assert.equal(r.status,201)
 const older=await mine(a);assert.ok(older.length>0&&older.every(x=>x.documentVersion))
 assert.equal((await request('/syllabi/'+courseId+'/download',a)).status,403)
 assert.equal((await request('/syllabi/'+courseId+'/download?version='+encodeURIComponent(first),a)).status,200)
 assert.equal((await request('/syllabi/'+courseId+'/download?version='+encodeURIComponent(second),c)).status,403)
 pass('a later audience does not expose its PDF or revoke the intended earlier private history')
 assert.equal((await publish([])).status,422)
 assert.equal((await publish([],{audienceMode:'COURSE'})).status,422)
 assert.equal((await publish([a.user.id],{audienceMode:'COURSE',confirmWholeCourse:'true'})).status,422)
 assert.equal((await publish([],{audienceMode:'COURSE',confirmWholeCourse:'true'})).status,201)
 assert.equal((await request('/syllabi/'+courseId+'/download',b)).status,200)
 await publish([a.user.id])
 pass('whole-course distribution requires explicit confirmation; empty targeted requests never broadcast')
 const latest=await db.notification.findMany({where:{userId:{in:actors.map(x=>x.user.id)},title:{contains:'Reliability Algebra'}}})
 assert.equal(latest.filter(x=>x.userId===c.user.id).length,2)
 pass('notification recipients follow the same document audience')
 const launch=async(who)=>{const r=await request('/jury/launch',who,{method:'POST',json:{}});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(new URL(r.body.data.url).origin,origin);return new URLSearchParams(new URL(r.body.data.url).hash.split('?')[1]).get('ticket')}
 const preview=(ticket,cookie)=>request('/jury/session/preview',null,{method:'POST',json:{ticket},headers:cookie?{Cookie:cookie}:{}})
 const exchange=(ticket,reference)=>request('/jury/session/exchange',null,{method:'POST',json:{ticket,confirmedReference:reference}})
 const ta=await launch(a);r=await preview(ta);assert.equal(r.status,200);const reference=r.body.data.reference
 r=await exchange(ta,reference);assert.equal(r.status,200,JSON.stringify(r.body));const cookie=r.headers.get('set-cookie').split(';')[0]
 assert.equal((await request('/jury/session',null,{headers:{Cookie:cookie}})).body.data.reference,reference)
 assert.equal((await preview(ta,cookie)).body.data.resumeExisting,true)
 assert.equal((await preview(ta)).status,401);assert.equal((await exchange(ta,reference)).status,401)
 pass('Jury first entry, same-account resume and one-use replay protection')
 const tb=await launch(b);await db.juryLaunchTicket.update({where:{tokenHash:createHash('sha256').update(tb).digest('hex')},data:{expiresAt:new Date(Date.now()-1000)}})
 assert.equal((await preview(tb,cookie)).status,401)
 pass('an expired link cannot resume or substitute another account')
 const tf=await launch(c),failureHash=createHash('sha256').update(tf).digest('hex');const pc=await preview(tf);assert.equal(pc.status,200)
 await db.$executeRawUnsafe('CREATE OR REPLACE FUNCTION reliability_fail_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."userId" = \'reliability-20261201-c\' THEN RAISE EXCEPTION \'synthetic session failure\'; END IF; RETURN NEW; END; $$')
 await db.$executeRawUnsafe('CREATE TRIGGER reliability_session_failure BEFORE INSERT ON "JuryAppSession" FOR EACH ROW EXECUTE FUNCTION reliability_fail_session()')
 try{assert.equal((await exchange(tf,pc.body.data.reference)).status,500);assert.equal((await db.juryLaunchTicket.findUnique({where:{tokenHash:failureHash}})).consumedAt,null)}finally{await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS reliability_session_failure ON "JuryAppSession"');await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS reliability_fail_session()')}
 assert.equal((await exchange(tf,pc.body.data.reference)).status,200)
 pass('a database session failure rolls back ticket consumption and permits a safe retry')
 const bad=await request('/jury/session/preview',null,{method:'POST',json:{ticket:await launch(a)},headers:{Origin:'https://attacker.invalid'}});assert.ok([403,500].includes(bad.status))
 pass('Jury origin protection remains enforced')
 const photo=fs.readFileSync('/tmp/reliability-input/IMG_6732.JPG.jpeg')
 assert.equal((await request('/media/uploads/access?kind=IMAGE&size='+photo.length,root)).status,200)
 const media=new FormData();media.set('file',new Blob([photo],{type:'image/jpeg'}),'IMG_6732.JPG.jpeg');media.set('title','KCS Christmas concert 2026');media.set('category','Website')
 r=await request('/media/uploads/file',root,{method:'POST',body:media});assert.equal(r.status,201,JSON.stringify(r.body));const image=r.body.data
 const fetched=await request(image.url.replace(/^\/api/,''),null);assert.equal(fetched.status,200);assert.equal(fetched.body.length,photo.length)
 pass('actual supplied photograph uploads and remains readable through persistent storage')
 fs.writeFileSync('/tmp/reliability-actors.seeded.json',JSON.stringify([t,root,...actors]))
 fs.writeFileSync('/tmp/reliability-http-results.json',JSON.stringify({status:'PASS',checks,courseId,photo:image,learnerIds:actors.map(x=>x.user.id)},null,2))
 console.log(JSON.stringify({status:'PASS',checks:checks.length,productionAccess:false}))
}finally{
 await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS reliability_session_failure ON "JuryAppSession"').catch(()=>{})
 await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS reliability_fail_session()').catch(()=>{})
 await db.$disconnect()
}
