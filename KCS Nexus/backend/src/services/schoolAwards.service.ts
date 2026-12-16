import {reportPlacements} from './annualPlacementSnapshot.service.js'
import {createHash,randomUUID} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {prisma} from '../config/prisma.js'
import {ApiError} from '../utils/api.js'
import {officialCertificatePdf} from '../utils/officialCertificatePdf.js'
import {highSchoolGrade,schoolAwardDefinitions,schoolAwardDefinition,schoolAwardFilename,type SchoolAwardKind,type SchoolAwardRecipientType} from '../utils/schoolAwards.js'
import {officialDocumentAuthorityName} from './officialDocumentAuthority.service.js'
import {academicPeriodAccess} from './academicPeriodAccess.service.js'
import {familyEmailRecipients} from './familyEmailRecipients.js'
import {personalizeParentCorrespondence} from '../utils/parentCorrespondence.js'
import {certificateDeliveryEvidence} from '../utils/certificateDeliveryEvidence.js'
type DB=Prisma.TransactionClient
const action='SCHOOL_AWARD_ISSUED'
const identity={id:true,firstName:true,middleName:true,lastName:true,accountBlockedAt:true}as const
const person=(u:{firstName:string;middleName?:string|null;lastName:string})=>[u.lastName,u.middleName,u.firstName].filter(Boolean).join(' ')
const studentSelection={id:true,studentNumber:true,grade:true,section:true,status:true,archive:{select:{id:true}},user:{select:identity}}as const
const parentSelection={...identity,role:true,parentLinks:{orderBy:{studentId:'asc'}as const,select:{studentId:true,student:{select:{id:true,studentNumber:true,grade:true,section:true,user:{select:{firstName:true,middleName:true,lastName:true}}}}}}}as const
const json=(v:unknown)=>JSON.parse(JSON.stringify(v))as Prisma.InputJsonValue
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const invalid=()=>new ApiError(409,'AWARD_RECIPIENT_CHANGED')
type Source={id:string;recipientType:SchoolAwardRecipientType;name:string;userId:string;studentId:string;grade:string;identifier:string;archived:boolean}
async function source(type:SchoolAwardRecipientType,id:string,db:DB=prisma):Promise<Source>{
 if(type==='student'){
  const row=await db.studentProfile.findUnique({where:{id},select:studentSelection})
  if(!row)throw invalid()
  const archived=Boolean(row.archive)||Boolean(row.user.accountBlockedAt)||/^(archived|graduated|inactive|dismissed|expelled|deleted)$/i.test(row.status)
  return{id:row.id,recipientType:type,name:person(row.user),userId:row.user.id,studentId:row.id,grade:[row.grade,row.section].filter(Boolean).join(' '),identifier:row.studentNumber,archived}
 }
 const row=await db.user.findUnique({where:{id},select:parentSelection})
 if(!row||row.role==='STUDENT'||row.accountBlockedAt||!row.parentLinks.length)throw invalid()
 return{id:row.id,recipientType:type,name:person(row),userId:row.id,studentId:row.parentLinks[0].studentId,grade:'Family',identifier:'',archived:false}
}
export type AwardFile={attachmentId:string;documentId:string;fingerprint:string;filename:string;sha256:string;bytes:number}
export type SchoolAwardRecord={version:1;kind:SchoolAwardKind;recipientType:SchoolAwardRecipientType;recipientId:string;recipientName:string;studentId:string;grade:string;identifier:string;academicYear:string;issuedAt:string;includeAuthentication:boolean;archivedRecipientApproved?:boolean;files:{en:AwardFile;fr:AwardFile}}
const publicRecord=(row:{id:string;metadata:unknown})=>{
 const value=row.metadata as SchoolAwardRecord
 return{id:row.id,kind:value.kind,recipientType:value.recipientType,recipientId:value.recipientId,recipientName:value.recipientName,studentId:value.studentId,grade:value.grade,academicYear:value.academicYear,issuedAt:value.issuedAt,documentId:value.files.en.documentId,filenames:{en:value.files.en.filename,fr:value.files.fr.filename}}
}
export async function schoolAwardRecord(id:string,db:DB=prisma){
 const row=await db.auditLog.findFirst({where:{id,action,targetType:'SchoolAward'}})
 if(!row)throw new ApiError(404,'AWARD_NOT_FOUND')
 return{id:row.id,value:row.metadata as unknown as SchoolAwardRecord}
}
export async function schoolAwardCatalog(includeArchived=false){
 const [students,parents,cycle]=await Promise.all([
  prisma.studentProfile.findMany({where:includeArchived?{}:{archive:null,user:{accountBlockedAt:null}},select:studentSelection,orderBy:{user:{lastName:'asc'}}}),
  prisma.user.findMany({where:{role:{not:'STUDENT'},accountBlockedAt:null,parentLinks:{some:{}}},select:parentSelection,orderBy:{lastName:'asc'}}),
  academicPeriodAccess().catch(()=>null),
 ])
 return{definitions:schoolAwardDefinitions.map(({statementEn,statementFr,...value})=>value),activeAcademicYear:cycle?.activeAcademicYear??null,
  students:students.map(row=>({id:row.id,recipientType:'student',name:person(row.user),identifier:row.studentNumber,grade:row.grade,section:row.section,archived:Boolean(row.archive)||Boolean(row.user.accountBlockedAt)||/^(archived|graduated|inactive|dismissed|expelled|deleted)$/i.test(row.status)})).filter(row=>includeArchived||!row.archived),
  parents:parents.map(row=>({id:row.id,recipientType:'parent',name:person(row),identifier:'',grade:'Family',archived:false,children:row.parentLinks.map(link=>({id:link.student.id,name:person(link.student.user),grade:link.student.grade,section:link.student.section}))}))}
}
export async function listSchoolAwards(academicYear:string){
 const rows=await prisma.auditLog.findMany({where:{action,targetType:'SchoolAward',metadata:{path:['academicYear'],equals:academicYear}},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,metadata:true}})
 return rows.map(publicRecord)
}
async function signatures(actorId:string){
 const [actor,staff,authority]=await Promise.all([
  prisma.user.findUniqueOrThrow({where:{id:actorId},select:{officialSealImage:true}}),
  prisma.user.findMany({where:{role:{in:['ADMIN','STAFF','TEACHER']}},select:{firstName:true,middleName:true,lastName:true,signatureImage:true,staffFunction:true,staffProfile:{select:{function:true}}}}),
  officialDocumentAuthorityName('completion_certificate'),
 ])
 const tokens=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z]+/g)||[]
 const authorityTokens=new Set(tokens(authority))
 const matched=staff.filter(row=>{const values=tokens(person(row));return values.length>=2&&values.every(value=>authorityTokens.has(value))})
 const head=staff.find(row=>/head of school|school head|directeur|direction|owner/i.test((row.staffFunction||'')+' '+(row.staffProfile?.function||'')))
 return{principal:{name:authority,image:matched.length===1?matched[0].signatureImage:null},headOfSchool:head?{name:person(head),image:head.signatureImage}:null,seal:actor.officialSealImage}
}
type Issue={requestId:string;kind:SchoolAwardKind;academicYear:string;recipientIds:string[];confirmedEligibility:true;includeArchived:boolean;includeAuthentication:boolean}
export async function issueSchoolAwards(actorId:string,input:Issue){
 const definition=schoolAwardDefinition(input.kind),ids=[...new Set(input.recipientIds)].sort()
 const key='award-batch-'+digest([actorId,input.requestId]),requestHash=digest({...input,requestId:undefined,recipientIds:ids})
 const replay=async(db:DB)=>{
  const row=await db.auditLog.findUnique({where:{id:key},select:{metadata:true}})
  if(!row)return null
  const m=row.metadata as {requestHash:string;awardIds:string[]}
  if(m.requestHash!==requestHash)throw new ApiError(409,'AWARD_REQUEST_CONFLICT')
  const rows=await db.auditLog.findMany({where:{id:{in:m.awardIds},action},select:{id:true,metadata:true}})
  return rows.map(publicRecord)
 }
 const previous=await replay(prisma);if(previous)return previous
 const targets=await Promise.all(ids.map(id=>source(definition.recipientType,id)))
 if(!input.includeArchived&&targets.some(row=>row.archived))throw new ApiError(409,'AWARD_ARCHIVED_SELECTION')
 const placements=await reportPlacements(targets.filter(row=>row.recipientType==='student').map(row=>({studentId:row.studentId,term:input.academicYear})))
 const awardedGrade=(target:Source)=>{const frozen=placements.get('academic-placement:'+input.academicYear+':'+target.studentId);return target.recipientType==='student'&&frozen?[frozen.grade,frozen.section].filter(Boolean).join(' '):target.grade}
 if(definition.grade12Only&&targets.some(target=>!highSchoolGrade(awardedGrade(target))))throw new ApiError(409,'AWARD_GRADE_12_ONLY')
 const assets=await signatures(actorId),issued=new Date()
 const documents:Array<{target:Source;grade:string;files:Record<'en'|'fr',Awaited<ReturnType<typeof officialCertificatePdf>>&{filename:string}>;id:string}>=[]
 for(const target of targets){
  const grade=awardedGrade(target)
  const files={}as Record<'fr'|'en',Awaited<ReturnType<typeof officialCertificatePdf>>&{filename:string}>
  for(const language of ['en','fr']as const){
   const pdf=await officialCertificatePdf({studentId:target.studentId,studentNumber:target.identifier,studentName:target.name,grade,academicYear:input.academicYear,documentType:'award',language,includeAuthentication:input.includeAuthentication,issuedAt:issued,award:{kind:input.kind,recipientType:target.recipientType,recipientId:target.id,recipientName:target.name},...assets})
   files[language]={...pdf,filename:schoolAwardFilename({kind:input.kind,grade,academicYear:input.academicYear,recipientName:target.name,language})}
  }
  documents.push({target,grade,files,id:'school-award-'+randomUUID()})
 }
 return prisma.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))',key)
  const repeated=await replay(tx);if(repeated)return repeated
  const userIds=targets.map(row=>row.userId).sort()
  await tx.$queryRawUnsafe('SELECT id FROM "User" WHERE id=ANY($1::text[]) ORDER BY id FOR SHARE',userIds)
  const studentIds=[...new Set(targets.map(row=>row.studentId))].sort()
  await tx.$queryRawUnsafe('SELECT id FROM "StudentProfile" WHERE id=ANY($1::text[]) ORDER BY id FOR SHARE',studentIds)
  for(const target of targets)if(JSON.stringify(await source(target.recipientType,target.id,tx))!==JSON.stringify(target))throw invalid()
  const result=[]
  for(const item of documents){
   const files={}as Record<'en'|'fr',AwardFile>
   for(const language of ['en','fr']as const){
    const pdf=item.files[language],file=await tx.messageAttachment.create({data:{name:pdf.filename,mime:'application/pdf',size:pdf.buffer.length,data:pdf.buffer},select:{id:true}})
    files[language]={attachmentId:file.id,documentId:pdf.documentId,fingerprint:pdf.fingerprint,filename:pdf.filename,sha256:createHash('sha256').update(pdf.buffer).digest('hex'),bytes:pdf.buffer.length}
    await tx.auditLog.create({data:{actorId,action:'CERTIFICATE_VERIFICATION_ISSUED',targetType:'OfficialSchoolAward',targetId:pdf.documentId,metadata:json({awardId:item.id,awardKind:input.kind,recipientType:item.target.recipientType,recipientName:item.target.name,studentName:item.target.recipientType==='student'?item.target.name:undefined,studentNumber:item.target.identifier||undefined,grade:item.grade,academicYear:input.academicYear,language,fingerprint:pdf.fingerprint})}})
   }
   const value:SchoolAwardRecord={version:1,kind:input.kind,recipientType:item.target.recipientType,recipientId:item.target.id,recipientName:item.target.name,studentId:item.target.studentId,grade:item.grade,identifier:item.target.identifier,academicYear:input.academicYear,issuedAt:issued.toISOString(),includeAuthentication:input.includeAuthentication,archivedRecipientApproved:item.target.recipientType==='student'&&item.target.archived&&input.includeArchived,files}
   await tx.auditLog.create({data:{id:item.id,actorId,action,targetType:'SchoolAward',targetId:item.target.id,metadata:json(value)}})
   result.push(publicRecord({id:item.id,metadata:value}))
  }
  await tx.auditLog.create({data:{id:key,actorId,action:'SCHOOL_AWARD_BATCH_ISSUED',targetType:'SchoolAwardBatch',metadata:json({requestHash,awardIds:documents.map(item=>item.id),academicYear:input.academicYear,kind:input.kind,eligibilityConfirmed:true})}})
  return result
 },{maxWait:10000,timeout:60000})
}
export async function schoolAwardPdf(id:string,language:'fr'|'en'){
 const award=await schoolAwardRecord(id),file=award.value.files[language]
 const attachment=await prisma.messageAttachment.findUnique({where:{id:file.attachmentId},select:{data:true}})
 if(!attachment||createHash('sha256').update(attachment.data).digest('hex')!==file.sha256)throw new ApiError(409,'AWARD_DOCUMENT_UNAVAILABLE')
 return{buffer:attachment.data,filename:file.filename}
}
const parentIdentity={id:true,firstName:true,middleName:true,lastName:true,email:true,phone:true,accountBlockedAt:true}as const
async function currentParents(award:SchoolAwardRecord,db:DB=prisma){
 const links=await db.parentStudentLink.findMany({where:{studentId:award.studentId,...(award.recipientType==='parent'?{parentId:award.recipientId}:{})},select:{parent:{select:parentIdentity}},orderBy:{parentId:'asc'}})
 return links.map(row=>row.parent).filter(row=>!row.accountBlockedAt)
}
export async function schoolAwardRecipients(id:string){
 const {value}=await schoolAwardRecord(id),parents=await currentParents(value),emails=await familyEmailRecipients(parents,undefined,true)
 return parents.map(parent=>({id:parent.id,name:person(parent),emails:(emails.get(parent.id)||[]).map(target=>target.email)}))
}
export async function deliverSchoolAward(actorId:string,id:string,input:{requestId:string;language:'fr'|'en';parentIds:string[];confirmation:'SEND_AWARD'}){
 const {value:award}=await schoolAwardRecord(id),ids=[...new Set(input.parentIds)].sort(),key='award-send-'+digest([actorId,id,input.requestId]),requestHash=digest([id,ids,input.language])
 const replay=async(db:DB)=>{const row=await db.auditLog.findUnique({where:{id:key},select:{metadata:true}});if(!row)return null;const m=row.metadata as {requestHash:string;recipients:number};if(m.requestHash!==requestHash)throw new ApiError(409,'AWARD_REQUEST_CONFLICT');return{recipients:m.recipients,queued:true,awardId:id}}
 const previous=await replay(prisma);if(previous)return previous
 const parents=await currentParents(award)
 if(ids.length===0||ids.some(parentId=>!parents.some(row=>row.id===parentId))||(award.recipientType==='parent'&&(ids.length!==1||ids[0]!==award.recipientId)))throw new ApiError(409,'AWARD_PARENT_SELECTION')
 const selected=parents.filter(parent=>ids.includes(parent.id)),resolved=await familyEmailRecipients(selected)
 if(selected.some(parent=>(resolved.get(parent.id)?.length||0)===0))throw new ApiError(409,'AWARD_PARENT_EMAIL_MISSING')
 const targets=[...new Map(selected.flatMap(parent=>(resolved.get(parent.id)||[]).map(target=>[target.email,target]as const))).values()]
 const file=award.files.en
 await schoolAwardPdf(id,'en')
 const definition=schoolAwardDefinition(award.kind),fr=input.language==='fr',title=fr?definition.fr:definition.en
 const subject='KCS · '+title+' · '+award.recipientName
 const body=fr
  ? (award.recipientType==='parent'?'Nous avons le plaisir de vous adresser la distinction « '+title+' », décernée à '+award.recipientName+' en reconnaissance de son engagement.':'Nous avons le plaisir de vous informer que l’élève '+award.recipientName+' reçoit la distinction « '+title+' ».')+'\n\nLe certificat officiel pour l’année scolaire '+award.academicYear+' est joint à ce message en anglais. Son code QR permet d’en vérifier l’authenticité. Nous vous remercions de confirmer sa réception au moyen du lien prévu dans cet e-mail.'
  : (award.recipientType==='parent'?'We are pleased to share the '+title+', presented to '+award.recipientName+' in recognition of their commitment.':'We are pleased to inform you that the learner '+award.recipientName+' has been awarded the '+title+'.')+'\n\nThe official certificate for the '+award.academicYear+' academic year is attached in English. Its QR code verifies its authenticity. Please acknowledge receipt using the confirmation link in this email.'
 return prisma.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))',key)
  const repeated=await replay(tx);if(repeated)return repeated
  await tx.$queryRawUnsafe('SELECT id FROM "User" WHERE id=ANY($1::text[]) ORDER BY id FOR SHARE',ids)
  await tx.$queryRawUnsafe('SELECT "parentId" FROM "ParentStudentLink" WHERE "studentId"=$1 FOR SHARE',award.studentId)
  const current=await currentParents(award,tx)
  if(ids.some(parentId=>!current.some(row=>row.id===parentId))||JSON.stringify(current.filter(parent=>ids.includes(parent.id)))!==JSON.stringify(selected))throw new ApiError(409,'AWARD_PARENT_SELECTION')
  const messages=new Map<string,string>()
  for(const parent of selected){
   const text=personalizeParentCorrespondence(body,person(parent),input.language,key+':'+parent.id)
   const message=await tx.internalMessage.create({data:{senderId:actorId,recipientId:parent.id,subject,body:text,priority:'high',sharedAttachmentId:file.attachmentId,attachmentName:file.filename,attachmentMime:'application/pdf',attachmentSize:file.bytes},select:{id:true}})
   messages.set(parent.id,message.id)
   await tx.notification.create({data:{userId:parent.id,title:subject,message:text,type:'MESSAGE',link:'/portal/parent/messages'}})
  }
  await tx.correspondenceLog.createMany({data:targets.map(target=>({senderId:actorId,studentId:award.studentId,channel:'EMAIL',status:'QUEUED',subject,body:personalizeParentCorrespondence(body,target.name,input.language,key+':'+target.email),recipientName:target.name,recipientEmail:target.email,recipientPhone:target.phone,metadata:json({mailQueueVersion:1,internalMessageId:messages.get(target.parentId),recipientId:target.parentId,relationship:target.relationship,attempts:0,nextAttemptAt:new Date().toISOString(),priority:'HIGH',language:input.language,documentType:'certificate',certificateType:award.kind,awardId:id,documentId:file.documentId,documentLanguage:'en',certificateReceiptVersion:2,receiptDocumentId:file.documentId,receiptFingerprint:file.fingerprint,certificateAttachmentName:file.filename,certificateAttachmentBytes:file.bytes,certificateAttachmentSha256:file.sha256})}))})
  await tx.auditLog.create({data:{id:key,actorId,action:'SCHOOL_AWARD_DELIVERY_BATCH',targetType:'SchoolAward',targetId:id,metadata:json({requestHash,recipients:targets.length,language:input.language,documentLanguage:'en'})}})
  return{recipients:targets.length,queued:true,awardId:id}
 },{maxWait:10000,timeout:30000})
}
export async function schoolAwardReceipts(id:string){
 await schoolAwardRecord(id)
 const rows=await prisma.correspondenceLog.findMany({where:{channel:'EMAIL',metadata:{path:['awardId'],equals:id}},orderBy:{createdAt:'desc'},take:250,select:{id:true,recipientName:true,recipientEmail:true,status:true,sentAt:true,deliveredAt:true,createdAt:true,failureReason:true,metadata:true}})
 return rows.map(({metadata,...row})=>({...row,...certificateDeliveryEvidence({...row,metadata})}))
}
