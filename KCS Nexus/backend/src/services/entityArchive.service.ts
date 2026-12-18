import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {prisma} from '../config/prisma.js'
import {env} from '../config/env.js'
import {ApiError} from '../utils/api.js'
import {academicPeriodAccess} from './academicPeriodAccess.service.js'
import {getOrbitSharedDirectory,invalidateOrbitSharedDirectory,confirmOrbitRegistryDeletion} from './orbitSharedDirectory.js'
type Kind='parent'|'student'|'employee'
const action='RECOVERABLE_ENTITY_ARCHIVE_STATE'
const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue
type Operation='archive'|'restore'
const locks=new Map<string,{operation:Operation;promise:Promise<any>}>()
const conflict=()=>new ApiError(409,'Another operation is already in progress for this record. Wait for its result before continuing.')
const serial=(id:string,operation:Operation,run:()=>Promise<any>)=>{
 const current=locks.get(id)
 if(current){if(current.operation===operation)return current.promise;throw conflict()}
 const request=run().finally(()=>{if(locks.get(id)?.promise===request)locks.delete(id)})
 locks.set(id,{operation,promise:request});return request
}
const stateId=(kind:Kind,id:string)=>'entity-archive-'+createHash('sha256').update(env.KCS_ORBIT_ORGANIZATION_ID+'::'+kind+'::'+id).digest('hex').slice(0,40)
async function request(url:string,key:string,body:any,registry:'source'|'orbit'='source'){
 const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-api-key':key,...(registry==='orbit'?{'x-app-slug':'KCS_NEXUS'}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)})
 const data=await response.json().catch(()=>({}))
 // An upstream integration refusal does not invalidate the operator's Nexus session.
 if(response.status===401||response.status===403)throw new ApiError(502,'La liaison avec le registre a été refusée. Vérifiez l’état dans Archives avant de reprendre. / Registry connection refused. Check Archives before resuming.')
 if(!response.ok)throw new ApiError(response.status,data.message||data.detail||'The archival service could not confirm this operation.')
 return data
}
const orbit=(operation:string,state:any,reason:string)=>request(env.KCS_ORBIT_API_URL!.replace(/\/$/,'')+'/api/integration/registry/'+operation+'/'+state.canonicalType+'/'+encodeURIComponent(state.orbitId),env.KCS_ORBIT_API_KEY!,{organizationId:env.KCS_ORBIT_ORGANIZATION_ID,confirmation:operation==='archive'?'ARCHIVER':'RESTAURER',reason,...(operation==='restore'?state.centralReceipt:{})},'orbit')
const source=(body:any)=>{
 if(!env.SAVANEX_API_URL||!env.SAVANEX_AUTH_API_KEY)throw new ApiError(503,'The source registry must be available before archiving or restoring an account.')
 return request(env.SAVANEX_API_URL.replace(/\/$/,'')+'/api/integration/registry-lifecycle/',env.SAVANEX_AUTH_API_KEY,body)
}
function publicState(row:any){
 const state=row.metadata as any
 return {id:row.id,kind:state.kind,name:state.name,identifier:state.displayId,grade:state.local?.student?.grade||state.canonical?.className||null,reason:state.reason,status:state.status,archivedAt:state.archivedAt||row.createdAt,restoredAt:state.restoredAt,canRestore:['ARCHIVED','RESTORING'].includes(state.status),canResume:state.status==='ARCHIVING',recordsPreserved:true,enrollmentsDeferred:state.enrollmentsDeferred||0}
}
export async function entityArchives(){
 const rows=await prisma.auditLog.findMany({where:{action,targetType:'EntityArchive'},orderBy:{createdAt:'desc'}})
 return rows.map(publicState)
}
async function stored(id:string){const row=await prisma.auditLog.findFirst({where:{id,action,targetType:'EntityArchive'}});if(!row)throw new ApiError(404,'Recoverable archive not found.');return row}
async function saveState(id:string,state:any){return prisma.auditLog.update({where:{id},data:{metadata:json(state)}})}
async function localSnapshot(target:any,kind:Kind){
 const aliases=(target.externalIds||[]).map((row:any)=>row.externalId)
 const rows=await prisma.user.findMany({where:{OR:[{orbitUserId:target.id},{id:{in:aliases}}]},select:{id:true,accountBlockedAt:true,accountBlockedReason:true,accountBlockedBy:true,studentProfile:{include:{enrollments:true,archive:true}},parentLinks:true}})
 if(rows.length>1)throw new ApiError(409,'Conflicting local identities must be reviewed before archival.')
 const user=rows[0]
 if(!user)return null
 if(user.studentProfile?.archive)throw new ApiError(409,'This learner already has an archive. Review the existing record.')
 return {userId:user.id,accountBlockedAt:user.accountBlockedAt,accountBlockedReason:user.accountBlockedReason,accountBlockedBy:user.accountBlockedBy,parentLinks:kind==='parent'?user.parentLinks:[],student:user.studentProfile?{id:user.studentProfile.id,studentNumber:user.studentProfile.studentNumber,grade:user.studentProfile.grade,section:user.studentProfile.section,status:user.studentProfile.status,enrollments:user.studentProfile.enrollments}:null}
}
async function archivePrepared(id:string,actorId:string){
 return serial(id,'archive',async()=>{
  let row=await stored(id),state=row.metadata as any
  if(state.status==='ARCHIVED')return publicState(row)
  if(state.status!=='ARCHIVING')throw new ApiError(409,'This record is not awaiting archival.')
  const protectedUser=state.local?await prisma.user.findUnique({where:{id:state.local.userId},select:{id:true,email:true}}):null
  if(protectedUser?.id===actorId||protectedUser?.email.toLowerCase()===env.SUPERADMIN_EMAIL.toLowerCase()||state.canonical?.email?.toLowerCase()===env.SUPERADMIN_EMAIL.toLowerCase())throw new ApiError(403,'Your Super Administrator identity cannot be archived.')
  if(!state.sourceContext){
   const captured=await source({action:'capture',entityType:state.canonicalType,identity:state.canonical})
   state={...state,sourceContext:captured};await saveState(id,state)
  }
  if(state.sourceContext.sourceFound)await source({action:'archive',signedContext:state.sourceContext.signedContext})
  const centralReceipt=await orbit('archive',state,state.reason)
  if(!centralReceipt.archived||!centralReceipt.identity||!centralReceipt.stateId||!centralReceipt.generation)throw new ApiError(502,'Incomplete central archive confirmation. Check Archives before resuming.')
  state={...state,centralReceipt};await saveState(id,state)
  confirmOrbitRegistryDeletion([centralReceipt.identity])
  await prisma.$transaction(async tx=>{
   const local=state.local
   if(local){
    await tx.$queryRawUnsafe('SELECT id FROM "User" WHERE id = $1 FOR UPDATE',local.userId)
    const user=await tx.user.findUniqueOrThrow({where:{id:local.userId},select:{id:true,accountBlockedAt:true,accountBlockedReason:true,accountBlockedBy:true}})
    if(!user.accountBlockedAt||user.accountBlockedReason==='Identity removed from official Orbit registry')await tx.user.update({where:{id:user.id},data:{accountBlockedAt:new Date(),accountBlockedReason:'ARCHIVED:NEXUS:'+id,accountBlockedBy:actorId,loginLockedUntil:null}})
    await tx.refreshToken.deleteMany({where:{userId:user.id}})
    if(state.kind==='parent')await tx.parentStudentLink.deleteMany({where:{parentId:user.id}})
    if(local.student){
     const student=local.student
     await tx.$queryRawUnsafe('SELECT id FROM "StudentProfile" WHERE id = $1 FOR UPDATE',student.id)
     const existing=await tx.studentArchive.findUnique({where:{studentId:student.id}})
     if(existing&&((existing.archivedSnapshot as any)?.archiveType!=='ORBIT_REGISTRY_REMOVAL')&&((existing.archivedSnapshot as any)?.lifecycleStateId!==id))throw new ApiError(409,'Another learner archive was created. No historical record was overwritten.')
     const archivedSnapshot={archiveType:'ADMINISTRATIVE_REMOVAL',lifecycleStateId:id,identity:{userId:user.id,orbitUserId:state.orbitId,studentNumber:student.studentNumber,fullName:state.name},academicPlacement:{grade:student.grade,section:student.section},statusBeforeArchive:student.status,courseEnrollments:student.enrollments}
     const data={reason:state.reason,archivedSnapshot:json(archivedSnapshot),archivedById:actorId}
     await tx.studentArchive.upsert({where:{studentId:student.id},create:{...data,studentId:student.id,userId:user.id,studentNumber:student.studentNumber,orbitUserId:state.orbitId,fullName:state.name,grade:student.grade,section:student.section,effectiveDate:new Date()},update:data})
     await tx.enrollment.deleteMany({where:{studentId:student.id}})
     await tx.studentProfile.update({where:{id:student.id},data:{status:'archived'}})
    }
   }
   state={...state,status:'ARCHIVED',archivedAt:new Date().toISOString()}
   await tx.auditLog.update({where:{id},data:{metadata:json(state)}})
   await tx.auditLog.create({data:{actorId,action:'ENTITY_ARCHIVED_REVERSIBLY',targetType:'EntityArchive',targetId:id,metadata:json({kind:state.kind,orbitId:state.orbitId,reason:state.reason,centralReceipt,relationships:state.local,sourceContext:state.sourceContext})}})
  },{maxWait:10000,timeout:20000})
  invalidateOrbitSharedDirectory();return publicState(await stored(id))
 })
}
export async function archiveEntity(kind:Kind,identifier:string,reason:string,actorId:string,sourceEmployee?:any){
 if(!env.KCS_ORBIT_API_URL||!env.KCS_ORBIT_API_KEY||!env.KCS_ORBIT_ORGANIZATION_ID)throw new ApiError(503,'The central registry must be configured for recoverable archival.')
 const states=await prisma.auditLog.findMany({where:{action,targetType:'EntityArchive'}})
 const pending=states.find(row=>{const m=row.metadata as any;return m.kind===kind&&m.status!=='RESTORED'&&[m.identifier,m.orbitId,m.employeeSourceId].filter(Boolean).map(String).includes(identifier)})
 if(pending)return archivePrepared(pending.id,actorId)
 const directory=await getOrbitSharedDirectory(true,true),canonicalType=kind==='employee'?'teacher':kind
 const localStudent=kind==='student'?await prisma.studentProfile.findUnique({where:{id:identifier},select:{user:{select:{orbitUserId:true}},studentNumber:true}}):null
 const keys=new Set([identifier,localStudent?.user.orbitUserId,localStudent?.studentNumber,sourceEmployee?.orbit_id,sourceEmployee?.teacher_id,sourceEmployee?.employee_id].filter(Boolean))
 const collection=canonicalType==='student'?directory.students:canonicalType==='parent'?directory.parents:directory.teachers
 const matches=collection.filter((entity:any)=>keys.has(entity.id)||keys.has(entity.displayId)||keys.has(entity.studentNumber)||keys.has(entity.employeeId)||(entity.externalIds||[]).some((link:any)=>keys.has(link.externalId)))
 if(matches.length!==1)throw new ApiError(409,'The exact official identity could not be confirmed. Refresh the registry and retry.')
 const canonical=matches[0] as any,id=stateId(kind,canonical.id)
 const inProgress=locks.get(id)
 if(inProgress){if(inProgress.operation==='archive')return inProgress.promise;throw conflict()}
 const local=await localSnapshot(canonical,kind)
 if(local?.userId===actorId||canonical.email?.trim().toLowerCase()===env.SUPERADMIN_EMAIL.toLowerCase())throw new ApiError(403,'Your Super Administrator identity cannot be archived.')
 const cycle=await academicPeriodAccess()
 const initial={version:1,status:'ARCHIVING',kind,canonicalType,orbitId:canonical.id,identifier,employeeSourceId:sourceEmployee?.id,name:canonical.fullName,displayId:canonical.displayId||canonical.studentNumber||canonical.employeeId||canonical.id,reason,canonical:{id:canonical.id,fullName:canonical.fullName,externalIds:canonical.externalIds,studentNumber:canonical.studentNumber,employeeId:canonical.employeeId,email:canonical.email,className:canonical.className},local,academicYear:cycle.activeAcademicYear,preparedAt:new Date().toISOString()}
 await prisma.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))',id)
  const current=await tx.auditLog.findUnique({where:{id}}),metadata=current?.metadata as any
  if(current&&metadata.status!=='RESTORED')return
  await tx.auditLog.upsert({where:{id},create:{id,actorId,action,targetType:'EntityArchive',targetId:canonical.id,metadata:json(initial)},update:{actorId,metadata:json(initial)}})
 })
 return archivePrepared(id,actorId)
}
export async function resumeEntityArchive(id:string,actorId:string){return archivePrepared(id,actorId)}
export async function restoreEntityArchive(id:string,reason:string,actorId:string){
 return serial(id,'restore',async()=>{
  let row=await stored(id),state=row.metadata as any
  if(state.status==='RESTORED')return publicState(row)
  if(!['ARCHIVED','RESTORING'].includes(state.status)||!state.centralReceipt)throw new ApiError(409,'This archive is not ready for restoration.')
  if(state.sourceContext?.sourceFound)await source({action:'preflight',signedContext:state.sourceContext.signedContext})
  state={...state,status:'RESTORING',restoreReason:reason};await saveState(id,state)
  await orbit('restore',state,reason)
  invalidateOrbitSharedDirectory()
  if(state.sourceContext?.sourceFound)await source({action:'restore',signedContext:state.sourceContext.signedContext})
  const cycle=await academicPeriodAccess(),sameYear=Boolean(state.academicYear&&cycle.activeAcademicYear===state.academicYear)
  await prisma.$transaction(async tx=>{
   const local=state.local
   if(local){
    await tx.$queryRawUnsafe('SELECT id FROM "User" WHERE id = $1 FOR UPDATE',local.userId)
    const user=await tx.user.findUniqueOrThrow({where:{id:local.userId},select:{id:true,accountBlockedAt:true,accountBlockedReason:true,accountBlockedBy:true}})
    if(user.accountBlockedReason==='ARCHIVED:NEXUS:'+id||user.accountBlockedReason==='Identity removed from official Orbit registry'){
     await tx.user.update({where:{id:user.id},data:{accountBlockedAt:local.accountBlockedAt?new Date(local.accountBlockedAt):null,accountBlockedReason:local.accountBlockedReason||null,accountBlockedBy:local.accountBlockedBy||null}})
    }
    if(state.kind==='parent'){
     const links=local.parentLinks||[],students=await tx.studentProfile.findMany({where:{id:{in:links.map((link:any)=>link.studentId)}},select:{id:true}}),allowed=new Set(students.map(student=>student.id))
     await tx.parentStudentLink.createMany({data:links.filter((link:any)=>allowed.has(link.studentId)).map((link:any)=>({parentId:user.id,studentId:link.studentId,relation:link.relation})),skipDuplicates:true})
    }
    if(local.student){
     const student=local.student
     await tx.studentProfile.update({where:{id:student.id},data:{status:student.status||'active'}})
     const archive=await tx.studentArchive.findUnique({where:{studentId:student.id}})
     if(archive&&(archive.archivedSnapshot as any)?.lifecycleStateId===id)await tx.studentArchive.delete({where:{id:archive.id}})
     const memberships=student.enrollments||[],courses=sameYear?await tx.course.findMany({where:{id:{in:memberships.map((item:any)=>item.courseId)}},select:{id:true}}):[],allowed=new Set(courses.map(course=>course.id))
     const restored=memberships.filter((item:any)=>allowed.has(item.courseId))
     await tx.enrollment.createMany({data:restored.map((item:any)=>({courseId:item.courseId,studentId:student.id})),skipDuplicates:true})
     state={...state,enrollmentsDeferred:memberships.length-restored.length}
    }
   }
   state={...state,status:'RESTORED',restoredAt:new Date().toISOString(),restoreReason:reason}
   await tx.auditLog.update({where:{id},data:{metadata:json(state)}})
   await tx.auditLog.create({data:{actorId,action:'ENTITY_RESTORED_FROM_ARCHIVE',targetType:'EntityArchive',targetId:id,metadata:json({kind:state.kind,orbitId:state.orbitId,reason,centralReceipt:state.centralReceipt,enrollmentsDeferred:state.enrollmentsDeferred||0,credentialsUnchanged:true,independentBlocksPreserved:true})}})
  },{maxWait:10000,timeout:20000})
  invalidateOrbitSharedDirectory();return publicState(await stored(id))
 })
}
