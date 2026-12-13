import {readNexusAcademySession} from '../services/academyNexusSessions.js'
import {academicWorkspaceFor} from '../utils/academicApplicationAccess.js'
import {Router} from 'express'
import {Prisma} from '@prisma/client'
import multer from 'multer'
import {randomUUID,timingSafeEqual,createHash} from 'node:crypto'
import {prisma} from '../config/prisma.js'
import {env} from '../config/env.js'
import {authenticate,type AuthenticatedRequest} from '../middleware/auth.js'
import {asyncHandler,ApiError,success} from '../utils/api.js'
import {assertAccountAccess} from '../services/accountAccess.service.js'
import {academicCalendars} from '../services/reportAttendance.service.js'
import {databaseActorId} from '../utils/databaseActor.js'
import {z} from 'zod'
import {coursePeriodStates} from '../services/courseTeachingPeriods.service.js'
import {courseMatchesPeriod} from '../utils/courseTeachingPeriods.js'
import {pedagogyStatistics,publicLibrary} from '../utils/pedagogyPolicy.js'
export const pedagogyRouter=Router()
const text=z.string().trim().max(6000),id=z.string().min(1).max(150),year=z.string().regex(/^\d{4}-\d{4}$/).refine(v=>Number(v.slice(5))===Number(v.slice(0,4))+1)
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v})
const chapter=z.object({id:z.string().uuid(),title:z.string().trim().min(1).max(300),startDate:date,endDate:date}).strict().refine(v=>v.startDate<=v.endDate)
const plan=z.object({revision:z.number().int().min(0),title:text,objectives:text,reference:text,published:z.boolean(),reviewNote:text,nextReviewDate:date.or(z.literal('')),chapters:z.array(chapter).max(100)}).strict().refine(v=>new Set(v.chapters.map(c=>c.id)).size===v.chapters.length)
const report=z.object({revision:z.number().int().min(0),entries:z.array(z.object({chapterId:z.string().uuid(),status:z.enum(['NOT_STARTED','IN_PROGRESS','COMPLETED']),actualDate:date.or(z.literal('')),note:text}).strict()).max(100)}).strict()
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:15*1024*1024,files:1,fields:8,fieldSize:100000}})
const fullName=(u:any)=>[u.lastName,u.middleName,u.firstName].filter(Boolean).join(' ')
// Federated callers supply their own verified session; client-supplied user IDs and roles are ignored.
pedagogyRouter.use(asyncHandler(async(req:AuthenticatedRequest,res,next)=>{
 if(req.path.startsWith('/planner/')){
  const r=await fetch(new URL('/api/ecosystem/session-check',process.env.LESSON_PLAN_INTERNAL_URL||'http://lessonplan_api:3001'),{method:'POST',headers:{authorization:req.header('authorization')||''},signal:AbortSignal.timeout(8000)})
  const b=await r.json().catch(()=>null) as any
  if(!r.ok||!b?.allowed||typeof b.nexusUserId!=='string')throw new ApiError(r.status===403?403:401,'PEDAGOGY_SESSION_REQUIRED')
  req.user={sub:b.nexusUserId,role:'teacher'};req.url=req.url.replace(/^\/planner/,'');return next()
 }
 if(req.path.startsWith('/academy/')){
  const a=Buffer.from(req.header('x-api-key')||''),b=Buffer.from(env.ACADEMY_INTEGRATION_KEY||'')
  if(!b.length||a.length!==b.length||!timingSafeEqual(a,b))throw new ApiError(401,'PEDAGOGY_SESSION_REQUIRED')
  const native=await readNexusAcademySession(req.header('x-academy-session'));
  if(native){if(!['superadmin','principal','senior','teacher','student'].includes(native.nexusWorkspace)&&!(req.method==='GET'&&/^\/academy\/resources(?:\/[^/]+(?:\/file)?)?$/.test(req.path)))throw new ApiError(403,'ACADEMY_LIBRARY_READ_ONLY');res.locals.academyLibraryRequest=req.method==='GET'&&/^\/academy\/resources(?:\/[^/]+(?:\/file)?)?$/.test(req.path);res.locals.academyWorkspace=native.nexusWorkspace;req.user={sub:native.nexusUserId,role:'admin'};req.url=req.url.replace(/^\/academy/,'');return next()}
  const r=await fetch((env.KCS_ORBIT_API_URL||'').replace(/\/$/,'')+'/api/academy/sso/validate',{method:'POST',headers:{'content-type':'application/json','x-api-key':env.ACADEMY_INTEGRATION_KEY!},body:JSON.stringify({token:req.header('x-academy-session')}),signal:AbortSignal.timeout(8000)})
  const identity=await r.json().catch(()=>null) as any
  if(!r.ok||identity?.organizationId!==env.KCS_ORBIT_ORGANIZATION_ID||!(identity.sourceIdentityId||identity.orbitId))throw new ApiError(401,'PEDAGOGY_SESSION_REQUIRED')
  const u=await prisma.user.findUnique({where:{orbitUserId:identity.sourceIdentityId||identity.orbitId},select:{id:true}})
  if(!u)throw new ApiError(403,'PEDAGOGY_SESSION_REQUIRED')
  req.user={sub:u.id,role:'teacher'};req.url=req.url.replace(/^\/academy/,'');return next()
 }
 return authenticate(req,res,next)
}))
pedagogyRouter.use(asyncHandler(async(req:AuthenticatedRequest,res,next)=>{
 const a=await assertAccountAccess(req.user!.sub)
 const u=req.user!.sub==='configured-superadmin'?{id:req.user!.sub,role:'ADMIN',permissions:[] as string[],teacherProfile:null}:await prisma.user.findUnique({where:{id:req.user!.sub},include:{teacherProfile:true}})
 if(!u||u.permissions.includes('nexus:media-only')&&!res.locals.academyLibraryRequest)throw new ApiError(403,'PEDAGOGY_ACCESS_REQUIRED')
 const workspace=academicWorkspaceFor(u,req.user!.sub==='configured-superadmin'||Boolean('email'in u&&process.env.SUPERADMIN_EMAIL&&String(u.email).toLowerCase()===process.env.SUPERADMIN_EMAIL.trim().toLowerCase()));
 res.locals.actor=u;res.locals.superAdmin=workspace==='superadmin';res.locals.manager=Boolean(workspace&&['superadmin','principal','senior'].includes(workspace)&&(!res.locals.academyWorkspace||['superadmin','principal','senior'].includes(res.locals.academyWorkspace)));res.set('Cache-Control','private, no-store');next()
}))
async function scope(req:any){const calendars=await academicCalendars({strict:true}),active=calendars.find(c=>c.isCurrent),academicYear=year.parse(req.query.academicYear||active?.name),semester=z.coerce.number().int().min(1).max(2).parse(req.query.semester||1);return{academicYear,semester,activeYear:active?.name,calendars}}
const headKey=(s:any,c:string)=>`pedagogy:${s.academicYear}:${s.semester}:${c}`
async function courseFor(req:any,res:any){if(!res.locals.manager&&!['TEACHER','STAFF','ADMIN'].includes(res.locals.actor.role))throw new ApiError(403,'PEDAGOGY_TEACHER_REQUIRED');const c=await prisma.course.findUnique({where:{id:id.parse(req.params.courseId)},include:{teacher:{include:{user:true}}}});if(!c||(!res.locals.manager&&c.teacher.userId!==res.locals.actor.id))throw new ApiError(403,'PEDAGOGY_COURSE_ACCESS_REQUIRED');const s=await scope(req),periods=await coursePeriodStates([c.id]);if(!courseMatchesPeriod(periods.get(c.id)?.periods||[],s.academicYear,'Semester '+s.semester))throw new ApiError(409,'PEDAGOGY_COURSE_PERIOD_REQUIRED');return c}
async function writable(s:any){if(s.academicYear!==s.activeYear)throw new ApiError(409,'PEDAGOGY_HISTORICAL_READ_ONLY');const closed=await prisma.auditLog.findFirst({where:{action:'ACADEMIC_PERIOD_CLOSED',targetType:'AcademicPeriodClosure',AND:[{metadata:{path:['academicYear'],equals:s.academicYear}},{metadata:{path:['term'],equals:'Annual final'}}]},select:{id:true}});if(closed)throw new ApiError(409,'PEDAGOGY_HISTORICAL_READ_ONLY')}
async function store(key:string,type:string,targetId:string,action:string,body:any,revision:number,actorId:string|null){return prisma.$transaction(async tx=>{await tx.$queryRaw(Prisma.sql`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${key}))`);const h=await tx.auditLog.findUnique({where:{id:key}}),previous=h?.metadata as any;if((previous?.revision||0)!==revision)throw new ApiError(409,'PEDAGOGY_REVISION_CONFLICT');const saved={...body,revision:revision+1,updatedAt:new Date().toISOString(),updatedBy:actorId};await tx.auditLog.upsert({where:{id:key},create:{id:key,actorId,action:action+'_HEAD',targetType:type,targetId,metadata:saved},update:{actorId,metadata:saved}});await tx.auditLog.create({data:{actorId,action,targetType:type+'History',targetId,metadata:saved}});return saved})}
pedagogyRouter.get('/board',asyncHandler(async(req,res)=>{
 const s=await scope(req),manager=res.locals.manager,[courses,heads,clock]=await Promise.all([prisma.course.findMany({where:manager?{teacher:{user:{accountBlockedAt:null}}}:{teacherId:res.locals.actor.teacherProfile?.id||'__none__'},include:{teacher:{include:{user:{select:{id:true,firstName:true,middleName:true,lastName:true}}}}},orderBy:{name:'asc'}}),prisma.auditLog.findMany({where:{targetType:{in:['PedagogicalPlan','PedagogicalProgress']},AND:[{metadata:{path:['academicYear'],equals:s.academicYear}},{metadata:{path:['semester'],equals:s.semester}}]},select:{id:true,metadata:true}}),prisma.$queryRaw<Array<{now:Date}>>`SELECT clock_timestamp() as now`])
 const map=new Map(heads.map(h=>[h.id,h.metadata as any])),schoolDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kinshasa'}).format(clock[0].now)
 const periodStates=await coursePeriodStates(courses.map(c=>c.id)),teachers=manager?await prisma.user.findMany({where:{teacherProfile:{isNot:null},role:{in:['TEACHER','STAFF','ADMIN']},accountBlockedAt:null},select:{id:true,firstName:true,middleName:true,lastName:true},orderBy:{lastName:'asc'}}):[]
 const rows=courses.filter(c=>courseMatchesPeriod(periodStates.get(c.id)?.periods||[],s.academicYear,"Semester "+s.semester)).map(c=>{const key=headKey(s,c.id),plan=map.get(key)||{revision:0,title:'',objectives:'',reference:'',published:false,reviewNote:'',nextReviewDate:'',chapters:[]},progress=map.get(key+':progress')||{revision:0,entries:[]};const snapshot=s.academicYear!==s.activeYear?plan.course:null;return{id:c.id,name:snapshot?.name||c.name,grade:snapshot?.grade||c.grade,teacherId:snapshot?.teacherId||c.teacher.userId,teacher:snapshot?.teacher||fullName(c.teacher.user),plan,progress,statistics:pedagogyStatistics(plan,progress,schoolDate)}})
 return success(res,{...s,teachers:teachers.map(t=>({id:t.id,name:fullName(t)})),actorId:res.locals.actor.id,calendars:undefined,years:s.calendars.map(c=>c.name),manager,schoolDate,serverUtc:clock[0].now.toISOString(),readOnly:s.academicYear!==s.activeYear,rows})
}))
pedagogyRouter.put('/courses/:courseId/plan',asyncHandler(async(req:AuthenticatedRequest,res)=>{if(!res.locals.manager)throw new ApiError(403,'PEDAGOGY_ST_REQUIRED');const s=await scope(req),c=await courseFor(req,res),d=plan.parse(req.body);await writable(s);const calendar=s.calendars.find(c=>c.name===s.academicYear)!;if(d.chapters.some(ch=>ch.startDate<calendar.startDate.slice(0,10)||ch.endDate>calendar.endDate.slice(0,10)))throw new ApiError(400,'PEDAGOGY_DATE_OUTSIDE_YEAR');return success(res,await store(headKey(s,c.id),'PedagogicalPlan',c.id,'PEDAGOGICAL_PLAN_SAVED',{...d,academicYear:s.academicYear,semester:s.semester,course:{id:c.id,name:c.name,grade:c.grade,teacherId:c.teacher.userId,teacher:fullName(c.teacher.user)}},d.revision,await databaseActorId(req.user!.sub)))}))
pedagogyRouter.put('/courses/:courseId/progress',asyncHandler(async(req:AuthenticatedRequest,res)=>{const s=await scope(req),c=await courseFor(req,res),d=report.parse(req.body);await writable(s);if(c.teacher.userId!==res.locals.actor.id)throw new ApiError(403,'PEDAGOGY_OWNER_REQUIRED');const h=await prisma.auditLog.findUnique({where:{id:headKey(s,c.id)}}),p=h?.metadata as any;if(!p?.published||d.entries.some(e=>!p.chapters.some((c:any)=>c.id===e.chapterId))||new Set(d.entries.map(e=>e.chapterId)).size!==d.entries.length)throw new ApiError(400,'PEDAGOGY_PUBLISHED_CHAPTER_REQUIRED');if(d.entries.some(e=>e.actualDate&&e.actualDate>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kinshasa'}).format(new Date())))throw new ApiError(400,'PEDAGOGY_FUTURE_COMPLETION_DATE');if(d.entries.some(e=>e.status==='COMPLETED'&&!e.actualDate))throw new ApiError(400,'PEDAGOGY_COMPLETION_DATE_REQUIRED');return success(res,await store(headKey(s,c.id)+':progress','PedagogicalProgress',c.id,'PEDAGOGICAL_PROGRESS_SAVED',{...d,academicYear:s.academicYear,semester:s.semester},d.revision,await databaseActorId(req.user!.sub)))}))
pedagogyRouter.get('/courses/:courseId/history',asyncHandler(async(req,res)=>{const s=await scope(req),c=await courseFor(req,res);return success(res,await prisma.auditLog.findMany({where:{targetId:c.id,targetType:{in:['PedagogicalPlanHistory','PedagogicalProgressHistory']},AND:[{metadata:{path:['academicYear'],equals:s.academicYear}},{metadata:{path:['semester'],equals:s.semester}}]},select:{action:true,createdAt:true,metadata:true,actor:{select:{firstName:true,middleName:true,lastName:true}}},orderBy:{createdAt:'desc'},take:100}))}))
pedagogyRouter.get('/resources',asyncHandler(async(_req,res)=>{const manager=res.locals.manager,rows=await prisma.auditLog.findMany({where:{targetType:'PedagogicalResource'},orderBy:{createdAt:'desc'},select:{id:true,metadata:true}});return success(res,{manager,rows:[...new Map<string,any>([...publicLibrary,...rows.map(r=>({id:r.id,...r.metadata as object}))].map(r=>[r.id,r])).values()].filter((r:any)=>manager||(!r.withdrawn&&(r.scope==='LIBRARY'||r.recipientIds?.includes(res.locals.actor.id))))})}))
pedagogyRouter.post('/resources',(req,res,next)=>res.locals.manager?next():next(new ApiError(403,'PEDAGOGY_ST_REQUIRED')),upload.single('file'),asyncHandler(async(req:AuthenticatedRequest,res)=>{
 if(!res.locals.manager)throw new ApiError(403,'PEDAGOGY_ST_REQUIRED');const f=req.file,title=z.string().trim().min(1).max(300).parse(req.body.title),author=z.string().trim().max(300).parse(req.body.author||''),scope=z.enum(['LIBRARY','TEACHERS']).parse(req.body.scope),requestId=z.string().uuid().optional().parse(req.body.requestId||undefined),recipientIds=z.array(id).max(500).parse(JSON.parse(req.body.recipientIds||'[]'))
 if(!f||!(/\.pdf$/i.test(f.originalname)&&f.buffer.subarray(0,5).toString()==='%PDF-'||/\.txt$/i.test(f.originalname)&&!f.buffer.includes(0)))throw new ApiError(400,'PEDAGOGY_PDF_OR_TEXT_REQUIRED')
 const users=scope==='TEACHERS'?await prisma.user.findMany({where:{id:{in:recipientIds},teacherProfile:{isNot:null},role:{in:['TEACHER','STAFF','ADMIN']},accountBlockedAt:null},select:{id:true}}):[];if(scope==='TEACHERS'&&(!users.length||users.length!==new Set(recipientIds).size))throw new ApiError(400,'PEDAGOGY_ACTIVE_TEACHERS_REQUIRED')
 const actorId=await databaseActorId(req.user!.sub),resourceId='pedagogy-book:'+(requestId||randomUUID()),fingerprint=createHash('sha256').update(f.buffer).update(JSON.stringify({title,author,scope,recipientIds:[...recipientIds].sort()})).digest('hex');const saved=await prisma.$transaction(async tx=>{await tx.$queryRaw(Prisma.sql`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${resourceId}))`);const prior=await tx.auditLog.findUnique({where:{id:resourceId}});if(prior){if((prior.metadata as any)?.requestFingerprint!==fingerprint||prior.actorId!==actorId)throw new ApiError(409,'LIBRARY_REQUEST_CHANGED');return prior.metadata as Record<string,any>}const a=await tx.messageAttachment.create({data:{name:f.originalname.replace(/[\r\n]/g,'').slice(0,180),mime:/\.pdf$/i.test(f.originalname)?'application/pdf':'text/plain',size:f.size,data:f.buffer}}),metadata={title,author,scope,requestFingerprint:fingerprint,recipientIds:users.map(u=>u.id),attachmentId:a.id,filename:a.name,mime:a.mime,size:a.size,withdrawn:false,revision:1,updatedAt:new Date().toISOString()};await tx.auditLog.create({data:{id:resourceId,actorId,action:'PEDAGOGICAL_RESOURCE_HEAD',targetType:'PedagogicalResource',targetId:resourceId,metadata}});await tx.auditLog.create({data:{actorId,action:'PEDAGOGICAL_RESOURCE_PUBLISHED',targetType:'PedagogicalResourceHistory',targetId:resourceId,metadata}});if(users.length){await tx.internalMessage.createMany({data:users.map(u=>({senderId:actorId,recipientId:u.id,subject:title,body:'KCS · Nouvelle ressource pédagogique / New teaching resource: '+title,sharedAttachmentId:a.id}))});await tx.notification.createMany({data:users.map(u=>({userId:u.id,title:'KCS · Ressource pédagogique / Teaching resource',message:title,type:'MESSAGE' as const,link:'/portal/teacher/pedagogy'}))})}return metadata},{timeout:15000});return success(res,{id:resourceId,...saved})
}))
// Metadata and replacement keep an immutable history and reject stale edits.
pedagogyRouter.get('/resources/activity',asyncHandler(async(_req,res)=>{
 if(!res.locals.manager)throw new ApiError(403,'PEDAGOGY_ST_REQUIRED');
 const rows=await prisma.auditLog.findMany({where:{targetType:'PedagogicalResourceHistory'},select:{id:true,action:true,targetId:true,createdAt:true,metadata:true,actor:{select:{firstName:true,middleName:true,lastName:true}}},orderBy:{createdAt:'desc'},take:50});
 return success(res,rows.map(r=>({id:r.id,action:r.action,resourceId:r.targetId,createdAt:r.createdAt,title:(r.metadata as any)?.title||'',actor:r.actor?fullName(r.actor):'KCS',revision:(r.metadata as any)?.revision||0})));
}))
pedagogyRouter.put('/resources/:resourceId',asyncHandler(async(req:AuthenticatedRequest,res)=>{
 if(!res.locals.manager)throw new ApiError(403,'PEDAGOGY_ST_REQUIRED');
 const resourceId=id.parse(req.params.resourceId),d=z.object({revision:z.number().int().min(0),withdrawn:z.boolean().optional(),title:z.string().trim().min(1).max(300).optional(),author:z.string().trim().max(300).optional()}).strict().refine(v=>v.withdrawn!==undefined||v.title!==undefined||v.author!==undefined).parse(req.body);
 const h=await prisma.auditLog.findUnique({where:{id:resourceId}}),reference=publicLibrary.find(b=>b.id===resourceId);
 if(h?.targetType!=='PedagogicalResource'&&!reference)throw new ApiError(404,'PEDAGOGY_RESOURCE_NOT_FOUND');
 const {revision,...fields}=d;
 return success(res,await store(resourceId,'PedagogicalResource',resourceId,'PEDAGOGICAL_RESOURCE_UPDATED',{...(h?.metadata as object||reference),...fields},revision,await databaseActorId(req.user!.sub)));
}))
pedagogyRouter.post('/resources/:resourceId/file',(req,res,next)=>res.locals.manager?next():next(new ApiError(403,'PEDAGOGY_ST_REQUIRED')),upload.single('file'),asyncHandler(async(req:AuthenticatedRequest,res)=>{
 const resourceId=id.parse(req.params.resourceId),revision=z.coerce.number().int().min(0).parse(req.body.revision),f=req.file,actorId=await databaseActorId(req.user!.sub);
 if(!f||!(/\.pdf$/i.test(f.originalname)&&f.buffer.subarray(0,5).toString()==='%PDF-'||/\.txt$/i.test(f.originalname)&&!f.buffer.includes(0)))throw new ApiError(400,'PEDAGOGY_PDF_OR_TEXT_REQUIRED');
 const metadata=await prisma.$transaction(async tx=>{
  await tx.$queryRaw(Prisma.sql`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${resourceId}))`);
  const h=await tx.auditLog.findUnique({where:{id:resourceId}}),reference=publicLibrary.find(b=>b.id===resourceId),previous=(h?.metadata||reference) as any;
  if(h?.targetType!=='PedagogicalResource'&&!reference)throw new ApiError(404,'PEDAGOGY_RESOURCE_NOT_FOUND');
  if((previous?.revision||0)!==revision)throw new ApiError(409,'PEDAGOGY_REVISION_CONFLICT');
  const a=await tx.messageAttachment.create({data:{name:f.originalname.replace(/[\r\n]/g,'').slice(0,180),mime:/\.pdf$/i.test(f.originalname)?'application/pdf':'text/plain',size:f.size,data:f.buffer}});
  const saved={...previous,attachmentId:a.id,filename:a.name,mime:a.mime,size:a.size,revision:revision+1,updatedAt:new Date().toISOString(),updatedBy:actorId};
  await tx.auditLog.upsert({where:{id:resourceId},create:{id:resourceId,actorId,action:'PEDAGOGICAL_RESOURCE_HEAD',targetType:'PedagogicalResource',targetId:resourceId,metadata:saved},update:{actorId,metadata:saved}});
  await tx.auditLog.create({data:{actorId,action:'PEDAGOGICAL_RESOURCE_FILE_REPLACED',targetType:'PedagogicalResourceHistory',targetId:resourceId,metadata:saved}});return saved;
 },{timeout:15000});return success(res,metadata);
}))
pedagogyRouter.get('/resources/:resourceId/file',asyncHandler(async(req,res)=>{const h=await prisma.auditLog.findUnique({where:{id:id.parse(req.params.resourceId)}}),r=h?.metadata as any;if(h?.targetType!=='PedagogicalResource'||!r||r.withdrawn||(!res.locals.manager&&r.scope!=='LIBRARY'&&!r.recipientIds?.includes(res.locals.actor.id)))throw new ApiError(404,'PEDAGOGY_RESOURCE_NOT_FOUND');const a=await prisma.messageAttachment.findUnique({where:{id:r.attachmentId}});if(!a)throw new ApiError(404,'PEDAGOGY_RESOURCE_NOT_FOUND');res.set({'Content-Type':a.mime,'Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(a.name)}`,'X-Content-Type-Options':'nosniff'});res.send(a.data)}))
