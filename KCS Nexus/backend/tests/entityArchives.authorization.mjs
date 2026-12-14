import test from 'node:test'
import assert from 'node:assert/strict'
test('archive HTTP routes require the configured SuperAdmin and an explicit decision',{skip:process.env.RUN_ARCHIVE_DB_TESTS!=='1'},async()=>{
 const db=new URL(process.env.DATABASE_URL||'http://invalid')
 assert.equal(db.hostname,'entity-archives-db-qa');assert(db.pathname.startsWith('/archive_nexus')&&db.pathname.endsWith('_qa'))
 const {default:express}=await import('express'),{default:jwt}=await import('jsonwebtoken')
 const {entityArchivesRouter}=await import('../dist/routes/entity-archives.routes.js')
 const {studentsRouter}=await import('../dist/routes/students.routes.js')
 const {registryRouter}=await import('../dist/routes/registry.routes.js')
 const {employeesRouter}=await import('../dist/routes/employees.routes.js')
 const {prisma}=await import('../dist/config/prisma.js')
 const app=express();app.use(express.json());app.use('/api/entity-archives',entityArchivesRouter);app.use('/api/students',studentsRouter);app.use('/api/registry',registryRouter);app.use('/api/employees',employeesRouter)
 app.use((error,_req,res,_next)=>res.status(error.statusCode||error.status||(error.name==='ZodError'?400:500)).json({success:false,message:error.message}))
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port
 const token=(sub,role)=>jwt.sign({sub,role},process.env.JWT_SECRET,{expiresIn:'5m'})
 const root=token('configured-superadmin','admin'),teacher=token('qa-nexus-teacher','teacher'),administrator=token('qa-nexus-admin','admin')
 const call=(path,method='GET',bearer,body)=>fetch(base+path,{method,headers:{'content-type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},...(body?{body:JSON.stringify(body)}:{})})
 try{
  assert.equal((await call('/api/entity-archives')).status,401)
  for(const bearer of[teacher,administrator]){
   assert.equal((await call('/api/entity-archives','GET',bearer)).status,403)
   assert.equal((await call('/api/entity-archives','POST',bearer,{kind:'parent',identifier:'qa-parent',confirmation:'ARCHIVER',reason:'QA authorization refusal'})).status,403)
   for(const path of['/api/students/qa-profile-student','/api/registry/entities/parent/qa-parent','/api/employees/1'])assert.equal((await call(path,'DELETE',bearer,{confirmation:'ARCHIVER',reason:'QA authorization refusal'})).status,403)
  }
  const count=await prisma.auditLog.count({where:{action:'ENTITY_ARCHIVED_REVERSIBLY'}})
  assert.equal((await call('/api/entity-archives','POST',root,{})).status,400)
  assert.equal((await call('/api/entity-archives','POST',root,{kind:'parent',identifier:'qa-parent',confirmation:'DELETE',reason:'QA missing archive intent'})).status,400)
  for(const path of['/api/students/qa-profile-student','/api/registry/entities/parent/qa-parent','/api/employees/1']){
   const r=await call(path,'DELETE',root,{});assert.equal(r.status,400,await r.text())
   assert.equal((await call(path,'DELETE',root,{confirmation:'DELETE',reason:'QA refusal without explicit archive'})).status,400)
  }
  assert.equal(await prisma.auditLog.count({where:{action:'ENTITY_ARCHIVED_REVERSIBLY'}}),count)
  const archived=await call('/api/entity-archives','POST',root,{kind:'parent',identifier:'qa-parent',confirmation:'ARCHIVER',reason:'QA verified HTTP parent archival'})
  assert.equal(archived.status,200,await archived.clone().text())
  const archiveRow=(await archived.json()).data
  assert.equal(archiveRow.status,'ARCHIVED')
  const restoredParent=await call('/api/entity-archives/'+archiveRow.id+'/restore','POST',root,{confirmation:'RESTAURER',reason:'QA verified HTTP parent restoration'})
  assert.equal(restoredParent.status,200,await restoredParent.clone().text())
  assert.equal((await restoredParent.json()).data.status,'RESTORED')
  const response=await call('/api/entity-archives','GET',root);assert.equal(response.status,200,await response.clone().text());const text=await response.text()
  for(const forbidden of['signedContext','passwordHash','sourceContext','beforeUserTime'])assert(!text.includes(forbidden))
  const rows=JSON.parse(text).data;assert.equal(rows.length,3)
  const restored=rows.find(row=>row.kind==='student')
  assert.equal((await call('/api/entity-archives/'+restored.id+'/restore','POST',root,{confirmation:'ARCHIVER',reason:'QA invalid restoration decision'})).status,400)
 }finally{await new Promise(resolve=>server.close(resolve));await prisma.$disconnect()}
})
