import {test} from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import jwt from 'jsonwebtoken'
import {randomUUID} from 'node:crypto'

test('Archive retries, shared school vision and semester publishing on isolated fixtures',{skip:process.env.NEXUS_SEMESTER_TEST!=='1'},async()=>{
 const url=new URL(process.env.DATABASE_URL)
 assert.equal(url.hostname,'127.0.0.1')
 assert.equal(url.pathname,'/semester_test')
 assert.equal(process.env.NODE_ENV,'test')
 const {prisma:db}=await import('../dist/config/prisma.js')
 const {academicCalendarRouter}=await import('../dist/routes/academic-calendar.routes.js')
 const {siteContentRouter}=await import('../dist/routes/site-content.routes.js')
 const {entityArchivesRouter}=await import('../dist/routes/entity-archives.routes.js')
 const {academicScheduleForGrade,academicScheduleForTeacher}=await import('../dist/utils/academicSchedule.js')
 const {teachingStudentMatchesClass}=await import('../dist/services/teachingAttendance.service.js')
 const {teachingClassMatches}=await import('../dist/utils/teachingTimetable.js')
 const {groupSessions,sessionClasses}=await import('../dist/utils/semesterSession.js')
 const app=express()
 app.use(express.json({limit:'2mb'}))
 app.use('/calendar',academicCalendarRouter)
 app.use('/site',siteContentRouter)
 app.use('/archive',entityArchivesRouter)
 app.use((e,req,res,next)=>res.status(e.statusCode||e.status||(e.name==='ZodError'?400:500)).json({message:e.message}))
 const token=jwt.sign({role:'admin',sub:'configured-superadmin'},process.env.JWT_SECRET,{expiresIn:'3m'})
 const server=app.listen(0,'127.0.0.1')
 await new Promise(resolve=>server.once('listening',resolve))
 const original=global.fetch
 const call=async(path,body,status=200,method='PUT',signed=true)=>{
  const result=await original('http://127.0.0.1:'+server.address().port+path,{method:body?method:'GET',headers:{'content-type':'application/json',...(signed?{authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined})
  const value=await result.json()
  assert.equal(result.status,status,path+' '+String(value?.message).slice(0,220)+' '+result.status)
  return value
 }
 const entity=kind=>({id:'fixture-'+kind,fullName:'Test '+kind,externalIds:[]})
 const calendar={name:'2026-2027',isCurrent:true,startDate:'2026-08-01',endDate:'2027-06-30',status:'ACTIVE',periods:[]}
 let reject=true,accepted=0
 global.fetch=async(url,opts)=>{
  const path=new URL(url).pathname
  if(path.endsWith('registry-lifecycle/'))return Response.json({sourceFound:false})
  assert.equal(opts.headers['x-app-slug'],'KCS_NEXUS')
  assert.equal(opts.headers['x-api-key'],process.env.KCS_ORBIT_API_KEY)
  if(path.endsWith('/calendar'))return Response.json({calendars:[calendar]})
  if(path.endsWith('/shared-directory'))return Response.json({teachers:[entity('teacher')],students:[entity('student')],parents:[entity('parent')]})
  if(reject)return Response.json({message:'Unauthorized integration request'},{status:401})
  const [,action,kind,id]=path.match(/registry\/(archive|restore)\/(student|teacher|parent)\/([^/]+)$/)
  const input=JSON.parse(opts.body)
  assert.equal(input.confirmation,action==='archive'?'ARCHIVER':'RESTAURER')
  if(action==='restore')assert.equal(input.generation,1)
  accepted++
  return Response.json({archived:action==='archive',restored:action==='restore',stateId:'test-state',identity:{entityType:kind,id},generation:1})
 }
 try{
  for(const role of ['admin','student','parent','teacher'])await db.user.create({data:{id:'qa-'+role,email:role+'@example.invalid',role:role.toUpperCase(),firstName:'Test',lastName:role,orbitUserId:'fixture-'+role,accessCode:'QA-'+role,passwordHash:'qa-only'}})
  await db.studentProfile.create({data:{userId:'qa-student',id:'learner',grade:'Grade 9',section:'A',studentNumber:'TEST'}})
  await db.parentStudentLink.create({data:{parentId:'qa-parent',studentId:'learner',relation:'Guardian'}})
  const reason='Recoverable test fixture'
  const request={kind:'student',identifier:'learner',reason,confirmation:'ARCHIVER'}
  await call('/archive',request,401,'POST',false)
  await call('/archive',request,502,'POST')
  const [pending]=(await call('/archive')).data
  assert.equal(pending.status,'ARCHIVING')
  assert.equal(await db.studentArchive.count(),0)
  reject=false
  for(const [kind,identifier] of [['student','learner'],['parent','fixture-parent'],['employee','fixture-teacher']]){
   const path=kind==='student'?'/archive/'+pending.id+'/resume':'/archive'
   const archived=(await call(path,{...request,kind,identifier},200,'POST')).data
   assert.equal(archived.status,'ARCHIVED')
   assert.equal((await call('/archive',{...request,kind,identifier},200,'POST')).data.id,archived.id)
   if(kind==='student')assert.equal(await db.studentArchive.count(),1)
   if(kind==='parent')assert.equal(await db.parentStudentLink.count(),0)
   assert.equal((await call('/archive/'+archived.id+'/restore',{reason,confirmation:'RESTAURER'},200,'POST')).data.status,'RESTORED')
  }
  assert.equal(accepted,6)
  assert.equal(await db.studentArchive.count(),0)
  assert.equal(await db.parentStudentLink.count(),1)
  assert.equal(await db.user.count({where:{accountBlockedAt:{not:null}}}),0)
  console.log('Archive and restore OK for three entity types. Operator still signed in.')
  const text=value=>({kind:'text',value,original:'Initial'})
  const about={revision:0,language:'en',action:'draft',fields:{'school.vision':text('Vision 1'),'about.mission':text('Mission 1')}}
  const get=async(page,lang='en')=>(await call('/site?page='+page+'&language='+lang)).data.fields
  await call('/site/about',about)
  assert.deepEqual(await get('home'),{})
  await call('/site/about',{...about,revision:1,action:'publish'})
  assert.deepEqual(await get('about'),about.fields)
  assert.deepEqual(await get('home'),{'school.vision':text('Vision 1')})
  assert.deepEqual(await get('home','fr'),{})
  await call('/site/home',{...about,revision:1,action:'publish',fields:{'school.vision':text('Vision 2')}})
  assert.deepEqual(await get('about'),{...about.fields,'school.vision':text('Vision 2')})
  await call('/site/about',{...about,revision:2,action:'publish'},409)
  console.log('Website draft, publication, reverse sync and stale edits OK')
  const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
  const subject='Drama',teacherName='Micah Senga'
  const slots=days.flatMap(day=>{
   const sharedId=randomUUID()
   return ['Grade 9','Grade 12'].map(grade=>({grade,day,startTime:'11:00',endTime:'11:45',period:5,teacherName,subject,sharedId,classGroup:grade==='Grade 9'?'G9A':null}))
  })
  const ordinary={...slots[0],subject:'Math',sharedId:undefined,teacherName:'Other',startTime:'10:45',endTime:'11:30'}
  for(const semester of [1,2]){
   const path='/calendar/schedule',scope={academicYear:calendar.name,semester}
   const getRows=()=>call(path+'?academicYear='+calendar.name+'&semester='+semester)
   const {revision}=await getRows(),input={...scope,revision,entries:[ordinary,...slots]}
   await call(path,{...input,entries:[ordinary,ordinary]},409)
   await call(path,{...input,entries:[slots[0],{...slots[1],endTime:'12:00'}]},422)
   const saved=await call(path,input)
   assert.equal(saved.data.length,15)
   assert.equal(groupSessions(saved.data).length,8)
   const classes=sessionClasses(groupSessions(saved.data).find(g=>g.length===2))
   assert.equal(teachingStudentMatchesClass({grade:'Grade 9',section:'A'},classes),true)
   assert.equal(teachingStudentMatchesClass({grade:'Grade 9',section:'B'},classes),false)
   assert.equal(teachingStudentMatchesClass({grade:'Grade 10'},classes),false)
   assert.equal(teachingStudentMatchesClass({grade:'Grade 12'},classes),true)
   assert.equal(teachingClassMatches(classes,'Grade 12'),true)
   await call(path,input,409)
   const again=await getRows()
   assert.equal(again.revision,saved.revision)
   assert.equal(again.data.filter(r=>r.sharedId).length,14)
   const modified=slots.map(s=>s.day==='Monday'?{...s,room:'Hall'}:s)
   const next=await call(path,{...input,revision:saved.revision,entries:[ordinary,...modified]})
   assert.equal(next.data.filter(r=>r.room==='Hall').length,2)
   assert.equal(next.data.find(x=>x.subject==='Math').id,saved.data.find(x=>x.subject==='Math').id)
  }
  const timetable=await academicScheduleForTeacher({firstName:'Senga',lastName:'Micah'})
  assert.equal(timetable.length,7)
  assert.deepEqual(timetable.map(t=>t.day),days)
  assert.equal((await academicScheduleForTeacher({firstName:'Jean',lastName:'Senga'})).length,0)
  assert.equal((await academicScheduleForGrade('Grade 9','A')).length,8)
  assert.equal((await academicScheduleForGrade('Grade 9','B')).length,0)
  assert.equal((await academicScheduleForGrade('Grade 12')).length,7)
  // A cross-semester edit must never leave the class in neither or both timetables.
  const schedule='/calendar/schedule'
  const readSemester=semester=>call(schedule+'?academicYear='+calendar.name+'&semester='+semester)
  const first=await readSemester(1),second=await readSemester(2)
  const moved={...ordinary,day:'Tuesday',subject:'Transferred math',period:6,startTime:'13:00',endTime:'13:45'}
  const source={semester:1,revision:first.revision,entries:first.data.filter(row=>row.subject!=='Math')}
  const destination={semester:2,revision:second.revision,entries:[...second.data,moved]}
  const paired={academicYear:calendar.name,semesters:[destination,source]}
  await call(schedule,{...paired,semesters:[destination,destination]},400)
  await call(schedule,{...paired,semesters:[destination,{...source,semester:3}]},400)
  await call(schedule,{...paired,semesters:[destination,{...source,revision:'0'.repeat(64)}]},409)
  assert.equal((await readSemester(1)).revision,first.revision)
  assert.equal((await readSemester(2)).revision,second.revision)
  const transferred=await call(schedule,paired)
  assert.equal(transferred.data.length,16)
  assert.equal(transferred.data.filter(r=>r.subject===moved.subject&&r.semester===2).length,1)
  assert.equal((await readSemester(1)).data.length,14)
  await call(schedule,paired,409)
  const withoutSharedSession=transferred.data.filter(row=>row.day!=='Thursday')
  await call(schedule,{academicYear:calendar.name,semester:2,revision:transferred.revision,entries:withoutSharedSession})
  assert.equal((await readSemester(2)).data.length,14)
  assert.equal((await readSemester(1)).data.filter(row=>row.day==='Thursday').length,2)
  console.log('Both semesters, seven days, parallel classes, edits, student and teacher projections OK')
 }finally{global.fetch=original;server.close();await db.$disconnect()}
})
