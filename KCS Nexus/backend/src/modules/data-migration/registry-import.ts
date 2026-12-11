import { applyConfirmedRegistryDeletions } from '../../services/registryMirror.service.js'
import { createHash } from 'node:crypto'
import { prisma } from '../../config/prisma.js'
import { env } from '../../config/env.js'
import { getOrbitSharedDirectory, invalidateOrbitSharedDirectory } from '../../services/orbitSharedDirectory.js'
import { synchronizeOrbitEntityToNexus } from '../../services/orbitEntitySynchronization.js'
import { normalizeHeader, type ExistingIdentity } from '@ecosystem/shared-contracts'

type RecordData = Record<string, any>
type Row = {row:number; normalized:Record<string,string>; action:string; status:string; duplicates:Array<{id:string;confidence:number}>; registrySnapshot?:RecordData}
// A disconnected browser does not stop a job. A stopped server must not leave
// an unclaimable IMPORTING flag forever. Each processed row renews updatedAt.
export async function recoverAbandonedImports(){
 const cutoff=new Date(Date.now()-10*60*1000)
 const jobs=await prisma.importJob.findMany({where:{status:'IMPORTING',updatedAt:{lt:cutoff}},select:{id:true,report:true,updatedAt:true,createdRows:true,updatedRows:true}})
 for(const job of jobs){const rollback=(job.report as RecordData)?._operation==='ROLLBACK';const status=rollback?'ROLLBACK_PARTIAL':job.createdRows+job.updatedRows>0?'PARTIAL':'FAILED';const changed=await prisma.importJob.updateMany({where:{id:job.id,status:'IMPORTING',updatedAt:job.updatedAt},data:{status}});if(changed.count)await prisma.importChange.create({data:{importJobId:job.id,entityType:'BATCH',entityId:'recovery',operation:'FAILED',newValue:{message:'Processing was interrupted. Resume the saved job; accepted source writes will be verified without duplicating identities.'}}})}
}
export const canonicalImportEnabled = () => Boolean(env.KCS_ORBIT_API_URL && env.KCS_ORBIT_API_KEY && env.KCS_ORBIT_ORGANIZATION_ID)
const kindFor=(type:string)=>type==='STUDENT'?'student':type==='PARENT'?'parent':'teacher'
const staff=(type:string)=>type==='TEACHER'||type==='STAFF'
const compact=(value:RecordData)=>Object.fromEntries(Object.entries(value).filter(([key])=>!['photoData','photo_data','avatar','password','passwordHash','temporaryCredentials','credentialDelivery','user','parent','notificationDelivery'].includes(key)))
async function request(path:string,method='GET',body?:RecordData,employee=false):Promise<RecordData> {
  const origin=employee?env.SAVANEX_API_URL:env.KCS_ORBIT_API_URL,key=employee?env.SAVANEX_AUTH_API_KEY:env.KCS_ORBIT_API_KEY
  if(!origin||!key)throw new Error('The authoritative registry service is not configured')
  const url=new URL(origin.replace(/\/$/,'')+path)
  if(!employee&&['PUT','DELETE'].includes(method)&&url.pathname.startsWith('/api/integration/registry/')){url.searchParams.set('organizationId',env.KCS_ORBIT_ORGANIZATION_ID!);url.searchParams.set('identifierType','orbitId')}
  const response=await fetch(url,{method,headers:{'content-type':'application/json','x-api-key':key,'x-app-slug':'KCS_NEXUS','x-kcs-notification-owner':'NEXUS','x-kcs-import-mode':'silent'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)})
  const data=await response.json().catch(()=>({})) as RecordData
  if(!response.ok)throw new Error('Registry '+response.status+': '+String(data.message||data.detail||'Import was not accepted'))
  return data
}
export async function canonicalImportDirectory(entityType:string):Promise<RecordData[]>{
  if(staff(entityType)) {
    const values=await request('/api/integration/employees/', 'GET', undefined, true) as unknown as RecordData[]
    if(!Array.isArray(values))throw new Error('The employee registry returned an invalid directory')
    return values.filter(row=>entityType==='TEACHER'?row.employee_type==='teacher':row.employee_type!=='teacher').map(row=>({...compact(row),id:'employee:'+row.id,_id:String(row.id),firstName:row.first_name,middleName:row.middle_name,lastName:row.last_name,email:row.email,phone:row.phone||row.contact_phone,accessCode:row.access_code,employeeId:row.employee_id||row.teacher_id}))
  }
  const directory=await getOrbitSharedDirectory(true,true)
  return (entityType==='STUDENT'?directory.students:directory.parents).map(row=>({...compact(row),id:'orbit:'+row.id,_id:row.id}))
}
export function canonicalExisting(rows:RecordData[],entityType:string):ExistingIdentity[]{return rows.map(row=>({id:row.id,firstName:row.firstName||'',lastName:row.lastName||'',institutionalEmail:row.email||undefined,personalEmail:entityType==='PARENT'?row.email||undefined:undefined,phone:row.phone||undefined,orbitId:row._id,studentId:row.studentNumber||undefined,employeeId:row.employeeId||undefined,dateOfBirth:row.dateOfBirth?String(row.dateOfBirth).slice(0,10):undefined}))}
const stableCode=(jobId:string,row:number)=>'IMP-'+createHash('sha256').update(jobId+':'+row).digest('hex').slice(0,16).toUpperCase()
function names(row:RecordData){return [row.lastName,row.middleName,row.firstName].filter(Boolean).join(' ')}
function parentFor(row:Row,parents:RecordData[]){const value=row.normalized.parent||row.normalized.guardian||row.normalized.father||row.normalized.mother;if(!value)return undefined;const key=normalizeHeader(value);const found=parents.filter(p=>[p.id,p.accessCode,p.email,p.fullName,names(p),[p.firstName,p.middleName,p.lastName].filter(Boolean).join(' ')].some(v=>v&&normalizeHeader(v)===key));if(found.length!==1)throw new Error('Parent reference must match exactly one existing parent; use their access code or email');return found[0]}
function patchFor(type:string,row:Row,parents:RecordData[],creating:boolean,jobId:string){
 const n=row.normalized,code=stableCode(jobId,row.row),person:RecordData={firstName:n.firstName,lastName:n.lastName,...(n.middleName?{middleName:n.middleName}:{}),...(n.institutionalEmail||(type==='PARENT'?n.personalEmail:'')?{email:n.institutionalEmail||n.personalEmail}:{}),...(n.phone?{phone:n.phone}:{}),...(n.address?{physicalAddress:n.address}:{})}
 if(creating)person.accessCode=code
 if(type==='STUDENT'){
  if(n.gender)person.gender=n.gender
  if(n.studentId)person.studentNumber=n.studentId
  else if(creating)person.studentNumber=code
  const grade=n.grade||n.class;if(grade)person.className=[grade,n.grade&&n.class&&n.class!==n.grade?n.class:''].filter(Boolean).join(' ')
  if(n.dateOfBirth)person.dateOfBirth=n.dateOfBirth
  const parent=parentFor(row,parents);if(parent)person.parentOrbitId=parent.id
 }
 if(staff(type))return {first_name:person.firstName,last_name:person.lastName,...(n.middleName?{middle_name:n.middleName}:{}),...(person.email?{user_email:person.email}:{}),...(n.phone?{phone:n.phone}:{}),...(n.address?{address:n.address}:{})}
 return person
}
async function mirror(type:string,entity:RecordData,actorId:string,patch:RecordData){
 const kind=kindFor(type)
 if(staff(type)){
  let match:any;for(let attempt=0;attempt<7;attempt++){if(attempt)await new Promise(resolve=>setTimeout(resolve,Math.min(250*2**attempt,2500)));invalidateOrbitSharedDirectory();const directory=await getOrbitSharedDirectory(true,true)
  match=directory.teachers.find(item=>item.employeeId===entity.employee_id||item.employeeId===entity.teacher_id||item.externalIds?.some(link=>link.appSlug==='SAVANEX'&&[String(entity.id),String(entity.employee_id),String(entity.teacher_id)].includes(link.externalId)));if(match)break}
  if(!match)throw new Error('The employee was saved; central synchronization is pending. Resume this job to verify it.')
  return synchronizeOrbitEntityToNexus({entityType:'teacher',entity:match,actorId,patch:{}})
 }
 return synchronizeOrbitEntityToNexus({entityType:kind as 'student'|'parent',entity:{...entity,id:entity.id,organizationId:env.KCS_ORBIT_ORGANIZATION_ID},actorId,patch})
}
function sourceField(row:RecordData,key:string){return key==='parentOrbitId'?row.parentId??row.parentOrbitId??null:key==='user_email'?row.email??row.user_email??null:row[key]??null}
function sameApplied(current:RecordData,applied:RecordData){return Object.entries(applied).every(([key,value])=>['id','updatedAt','createdAt'].includes(key)||JSON.stringify(sourceField(current,key))===JSON.stringify(value??null))}
export async function commitCanonicalImport(input:{jobId:string;actorId:string;confirmation:string;background?:boolean}){
 if(input.confirmation!=='CONFIRM AND IMPORT')throw new Error('Explicit CONFIRM AND IMPORT confirmation is required')
 await recoverAbandonedImports();const job=await prisma.importJob.findFirst({where:{id:input.jobId,actorId:input.actorId}});if(!job)throw new Error('Import job not found')
 const report=job.report as RecordData
 if(job.status==='COMPLETED')return {jobId:job.id,status:job.status,created:job.createdRows,updated:job.updatedRows,merged:0,skipped:job.skippedRows,failed:job.failedRows,idempotent:true}
 if(!['READY','FAILED','PARTIAL'].includes(job.status)||report.error||!Array.isArray(report.rows))throw new Error('A validated preview without blocking errors is required')
 const claim=await prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(72618932)::text`
  if(await tx.importJob.findFirst({where:{status:'IMPORTING'}}))throw new Error('Another import is running. Wait for its result before continuing.')
  const prior=await tx.importJob.findMany({where:{actorId:job.actorId,organizationId:job.organizationId,fileHash:job.fileHash,entityType:job.entityType,sourceSystem:job.sourceSystem,status:'COMPLETED'}})
  const same=prior.find(item=>JSON.stringify(item.mapping)===JSON.stringify(job.mapping));if(same)return same
  const locked=await tx.importJob.updateMany({where:{id:job.id,status:job.status},data:{status:'IMPORTING',confirmedAt:new Date(),report:{...report,_operation:'IMPORT'} as never}});if(locked.count!==1)throw new Error('This job is already being processed');return null
 });
 if(claim)return {jobId:claim.id,status:claim.status,created:claim.createdRows,updated:claim.updatedRows,merged:0,skipped:claim.skippedRows,failed:claim.failedRows,idempotent:true}
 const run=async()=>{
 const counts={created:0,updated:0,merged:0,skipped:0,failed:0};let processed=0
 try {
  let directory=await canonicalImportDirectory(job.entityType)
  const parents=job.entityType==='STUDENT'?(await getOrbitSharedDirectory()).parents:[]
  for(const row of report.rows as Row[]){
   if(['SKIP','REVIEW'].includes(row.action)||row.status==='ERROR'){counts.skipped++;processed++;continue}
   const logs=await prisma.importChange.findMany({where:{importJobId:job.id,entityType:'CANONICAL_ROW',entityId:String(row.row)},orderBy:{changedAt:'desc'}})
   const saved=logs.find(item=>item.operation==='CREATE'||item.operation==='UPDATE')
   if(saved){counts[saved.operation==='CREATE'?'created':'updated']++;processed++;continue}
   let pending=logs.find(item=>item.operation==='PENDING'),before:RecordData|null=null,patch:RecordData,created=false,entity:RecordData
   if(pending){const stored=pending.newValue as RecordData;before=pending.oldValue as RecordData;patch=stored.patch;created=stored.created}
   else {
    const match=row.duplicates.filter(item=>item.confidence>=85);if(match.length>1)throw new Error('Several identities match row '+row.row)
    before=match.length?row.registrySnapshot||directory.find(item=>item.id===match[0].id)||null:null
    if(match.length&&!before)throw new Error('The matched identity changed; create a new preview')
    created=!before;patch=patchFor(job.entityType,row,parents,created,job.id)
    pending=await prisma.importChange.create({data:{importJobId:job.id,entityType:'CANONICAL_ROW',entityId:String(row.row),operation:'PENDING',oldValue:before as never,newValue:{patch,created} as never}})
   }
   const accepted=(pending!.newValue as RecordData)?.accepted
   if(accepted){const current=directory.find(item=>item._id===String(accepted.id));if(!current)throw new Error('The accepted source record no longer exists; review the saved job');const evidence=Object.fromEntries(Object.keys(patch).filter(key=>key!=='parentOrbitId').map(key=>[key,sourceField(accepted,key)]));if(!sameApplied(current,evidence))throw new Error('The source record changed after the interrupted write; create a new preview');entity=staff(job.entityType)?await request('/api/integration/employees/'+current._id+'/', 'GET', undefined,true):{...current,id:current._id}}
   else if(created){
    const code=stableCode(job.id,row.row)
    const recovered=directory.find(item=>item.accessCode===code||item.studentNumber===code||item.employeeId===code)
    if(recovered)entity=staff(job.entityType)?await request('/api/integration/employees/'+recovered._id+'/', 'GET', undefined,true):{...recovered,id:recovered._id}
    else if(staff(job.entityType)){
     const person:RecordData={...patch,...(patch.user_email?{email:patch.user_email}:{}),access_code:code,must_change_password:true};delete person.user_email
     const body={user:person,teacher_id:row.normalized.employeeId||code,employee_id:row.normalized.employeeId||code,employee_type:job.entityType==='TEACHER'?'teacher':'administrative',hire_date:new Date().toISOString().slice(0,10),department:'',qualification:'',specialization:''}
     entity=await request('/api/integration/employees/','POST',body,true)
    }else entity=(await request('/api/integration/registry/'+kindFor(job.entityType),'POST',{...patch,organizationId:env.KCS_ORBIT_ORGANIZATION_ID})).entity
   }else if(staff(job.entityType)){
    const current=await request('/api/integration/employees/'+before!._id+'/', 'GET', undefined,true)
    const expected=Object.fromEntries(Object.keys(patch).map(key=>[key,sourceField(before!,key)??'']))
    if(!sameApplied(current,expected)&&!sameApplied(current,patch))throw new Error('The employee changed since preview; create a new preview')
    entity=await request('/api/integration/employees/'+before!._id+'/','PATCH',patch,true)
   }else {
    const current=directory.find(item=>item._id===before!._id);if(!current)throw new Error('The entity no longer exists')
    const expected=Object.fromEntries(Object.keys(patch).map(key=>[key,sourceField(before!,key)]));if(!sameApplied(current,expected)&&!sameApplied(current,patch))throw new Error('The entity changed since preview; create a new preview')
    entity=(await request('/api/integration/registry/'+kindFor(job.entityType)+'/'+before!._id,'PUT',{...patch,organizationId:env.KCS_ORBIT_ORGANIZATION_ID})).entity
   }
   if(!entity?.id)throw new Error('The source registry did not return the saved identity')
   // Mark accepted source writes before the mirror; a retry verifies them rather
   // than creating another identity after a timeout or a temporary mirror error.
   await prisma.importChange.update({where:{id:pending!.id},data:{newValue:{patch,created,accepted:compact(entity)} as never}})
   const sync=await mirror(job.entityType,entity,input.actorId,patch)
   await prisma.importChange.update({where:{id:pending!.id},data:{operation:created?'CREATE':'UPDATE',newValue:{patch,created,accepted:compact(entity),localUserId:sync.localUserId} as never}})
   counts[created?'created':'updated']++;processed++
   directory=directory.filter(item=>item._id!==String(entity.id));directory.push({...compact(entity),id:(staff(job.entityType)?'employee:':'orbit:')+entity.id,_id:String(entity.id),employeeId:entity.employee_id})
   await prisma.importJob.update({where:{id:job.id},data:{createdRows:counts.created,updatedRows:counts.updated,skippedRows:counts.skipped}})
  }
 }catch(error){counts.failed=report.rows.length-processed;await prisma.importChange.create({data:{importJobId:job.id,entityType:'BATCH',entityId:String(processed),operation:'FAILED',newValue:{message:(error as Error).message,row:report.rows[processed]?.row} as never}})}
 invalidateOrbitSharedDirectory()
 const status=counts.failed?(counts.created+counts.updated?'PARTIAL':'FAILED'):'COMPLETED'
 await prisma.importJob.update({where:{id:job.id},data:{status,createdRows:counts.created,updatedRows:counts.updated,skippedRows:counts.skipped,failedRows:counts.failed,completedAt:new Date()}})
 return {jobId:job.id,status,...counts}
 }
 if(input.background){void run().catch(async error=>{try{await prisma.importJob.update({where:{id:job.id},data:{status:'FAILED',failedRows:report.rows.length,completedAt:new Date()}})}catch{/* The stale-job recovery path preserves the durable ledger. */}console.error('Import worker failed',job.id,error instanceof Error?error.name:'Error')});return {jobId:job.id,status:'IMPORTING',created:job.createdRows,updated:job.updatedRows,merged:0,skipped:job.skippedRows,failed:0,pending:true}}
 return run()

}
export async function rollbackCanonicalImport(input:{jobId:string;actorId:string;confirmation:string}){
 if(input.confirmation!=='ROLLBACK IMPORT')throw new Error('Explicit ROLLBACK IMPORT confirmation is required')
 const job=await prisma.importJob.findFirst({where:{id:input.jobId,actorId:input.actorId}});if(!job||!['COMPLETED','PARTIAL','FAILED','ROLLBACK_PARTIAL','ROLLBACK_BLOCKED'].includes(job.status))throw new Error('This job cannot be rolled back')
 const lock=await prisma.$transaction(async tx=>{await tx.$queryRaw`SELECT pg_advisory_xact_lock(72618932)::text`;if(await tx.importJob.findFirst({where:{status:'IMPORTING'}}))throw new Error('Another import or rollback is running');return tx.importJob.updateMany({where:{id:job.id,status:job.status},data:{status:'IMPORTING',report:{...(job.report as RecordData),_operation:'ROLLBACK'} as never}})});if(!lock.count)throw new Error('This job is already being processed')
 const changes=await prisma.importChange.findMany({where:{importJobId:job.id,entityType:'CANONICAL_ROW',rolledBackAt:null},orderBy:{changedAt:'desc'}})
 let restored=0,removed=0,blocked=0;const errors:Array<{changeId:string;reason:string}>=[]
 for(const change of changes){try{
  const state=change.newValue as RecordData,before=change.oldValue as RecordData|null,accepted=state.accepted
  if(!accepted)throw new Error('A source write is unconfirmed; resume the import before rollback')
  const all=await canonicalImportDirectory(job.entityType),current=all.find(item=>item._id===String(accepted.id))
  if(!current){if(state.created){removed++;await prisma.importChange.update({where:{id:change.id},data:{rolledBackAt:new Date()}});continue}throw new Error('The original entity no longer exists')}
  if(!sameApplied(current,Object.fromEntries(Object.keys(state.patch).map(key=>[key,sourceField(accepted,key)]))))throw new Error('The entity was edited after import; rollback requires review')
  if(state.created){
   if(job.entityType==='PARENT'&&current.studentIds?.length)throw new Error('The parent has linked learners; rollback requires review')
   if(state.localUserId){const user=await prisma.user.findUnique({where:{id:state.localUserId},include:{studentProfile:{include:{enrollments:{take:1},grades:{take:1},attendanceRecords:{take:1},submissions:{take:1},feeInvoices:{take:1}}},teacherProfile:{include:{courses:{take:1}}}}});if(user?.studentProfile&&[user.studentProfile.enrollments,user.studentProfile.grades,user.studentProfile.attendanceRecords,user.studentProfile.submissions,user.studentProfile.feeInvoices].some(rows=>rows.length)||user?.teacherProfile?.courses.length)throw new Error('The entity has academic or financial records; automatic rollback is blocked')}
   if(staff(job.entityType))await request('/api/integration/employees/'+current._id+'/','DELETE',undefined,true)
   else {const receipt=await request('/api/integration/registry/'+kindFor(job.entityType)+'/'+current._id+'?organizationId='+encodeURIComponent(env.KCS_ORBIT_ORGANIZATION_ID!),'DELETE');await applyConfirmedRegistryDeletions(receipt.removed||[{id:current._id,entityType:kindFor(job.entityType),email:current.email}])}
   removed++
  }else{
   const patch=Object.fromEntries(Object.keys(state.patch).map(key=>[key,before?sourceField(before,key):null]))
   const entity=staff(job.entityType)?await request('/api/integration/employees/'+current._id+'/','PATCH',patch,true):(await request('/api/integration/registry/'+kindFor(job.entityType)+'/'+current._id,'PUT',{...patch,organizationId:env.KCS_ORBIT_ORGANIZATION_ID})).entity
   await mirror(job.entityType,entity,input.actorId,patch);restored++
  }
  await prisma.importChange.update({where:{id:change.id},data:{rolledBackAt:new Date(),rollbackError:null}})
 }catch(error){blocked++;const reason=(error as Error).message;errors.push({changeId:change.id,reason});await prisma.importChange.update({where:{id:change.id},data:{rollbackError:reason}})}}
 invalidateOrbitSharedDirectory();const status=blocked?(restored+removed?'ROLLBACK_PARTIAL':'ROLLBACK_BLOCKED'):'ROLLED_BACK';await prisma.importJob.update({where:{id:job.id},data:{status}});return {jobId:job.id,status,restored,removed,blocked,errors}
}
