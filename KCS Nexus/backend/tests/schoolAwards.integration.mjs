import {deliveryRecipientUnavailable} from '../dist/services/deliveryRecipientAccess.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {writeFile,mkdir} from 'node:fs/promises'
import {prisma} from '../dist/config/prisma.js'
import {schoolAwardDefinitions} from '../dist/utils/schoolAwards.js'
import {officialCertificatePdf} from '../dist/utils/officialCertificatePdf.js'
import {admissionCertificatePdf} from '../dist/utils/admissionCertificatePdf.js'
import {ids,guard,seed,start,token} from './schoolAwards.fixture.mjs'
test('school awards preserve identity, issue real bilingual PDFs, enforce permissions and queue precise receipt-backed deliveries',async()=>{
 guard();await seed();const servers=await start();const base='http://127.0.0.1:5007/api'
 const proof=process.env.AWARD_QA_ARTIFACTS||'/proof/public';await mkdir(proof,{recursive:true})
 const request=async(path,options={})=>{const r=await fetch(base+path,{method:options.method||'GET',headers:{'content-type':'application/json',...(options.token===null?{}:{authorization:'Bearer '+(options.token||token())}),...(options.headers||{})},...(options.body?{body:JSON.stringify(options.body)}:{})});const data=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());return{status:r.status,data}}
 const make=(kind,recipientIds,extra={})=>({requestId:randomUUID(),kind,academicYear:'2026-2027',recipientIds,confirmedEligibility:true,includeArchived:false,includeAuthentication:true,...extra})
 const manifest=[]
 try{
  const endpoint='/school-awards/signatures'
  const teacher=token(ids.teacher,'teacher')
  assert.equal((await request(endpoint,{token:teacher})).status,403)
  assert.equal((await request(endpoint+'/print?kind=attendance&ink=1',{token:teacher})).status,403)
  assert.equal((await request(endpoint,{method:'POST',body:{},token:teacher})).status,403)
  const {defaultPair,resolveCertificateSigners}=await import('../dist/services/certificateSignatures.service.js')
  const sharp=(await import('sharp')).default
  let studio=(await request(endpoint)).data.data
  assert.equal(studio.models.length,15)
  const change=async(data,status=200)=>{
   const result=await request(endpoint,{method:'POST',body:{revision:studio.revision,...data}})
   assert.equal(result.status,status,'Signature '+data.action+' expected '+status+' received '+result.status)
   if(status===200)studio=result.data.data
  }
  const entry={action:'upload',role:'st',name:'QA Curriculum',authorized:true}
  await change({...entry,image:'data:image/png;base64,'+'A'.repeat(100)},400)
  const roleNames={st:'QA Curriculum',principal:studio.models[0].principal,headOfSchool:'QA Head',administrator:'QA Administrator'}
  for(const [role,name]of Object.entries(roleNames)){
   const line='<svg width="240" height="74" xmlns="http://www.w3.org/2000/svg"><path d="M 20 45 H 80 V 25 H 180 L 215 58" fill="none" stroke="navy" stroke-width="4"/></svg>'
   const image='data:image/png;base64,'+(await sharp(Buffer.from(line)).png().toBuffer()).toString('base64')
   if(role==='st')await change({...entry,image,authorized:false},400)
   if(role==='principal')await change({...entry,image,role,name:'UNRELATED NAME'},409)
   await change({...entry,image,role,name})
   assert.ok(studio.people[role].image.startsWith('data:image/png;base64,'))
  }
  await change({action:'remove',role:'st',confirmed:true,revision:studio.revision-1},409)
  for(const {kind} of studio.models){
   const ink=await resolveCertificateSigners(kind,true)
   const expected=kind==='attendance'?['administrator']:kind.includes('diploma')||kind.startsWith('high_school_')?['headOfSchool','st']:['completion','admission','graduation'].includes(kind)?['st','principal']:['headOfSchool']
   assert.deepEqual(ink.signers.map(s=>s.role),expected)
   assert.ok(ink.signers.every(s=>s.image&&s.name===roleNames[s.role]))
   assert.ok((await resolveCertificateSigners(kind,false)).signers.every(s=>s.image===null))
  }
  const printed=await request(endpoint+'/print?kind=attendance&ink=1')
  assert.equal(printed.data.data.signers[0].role,'administrator')
  await change({action:'rule',kind:'bookworm',pair:'principal_head'})
  assert.deepEqual((await resolveCertificateSigners('bookworm',true)).signers.map(s=>s.role),['principal','headOfSchool'])
  await change({action:'rule',kind:'bookworm',pair:defaultPair('bookworm')})
  await change({action:'remove',role:'principal',confirmed:true})
  assert.equal((await resolveCertificateSigners('completion',true)).principal.image,null)
  const edits=await prisma.auditLog.findMany({where:{action:'CERTIFICATE_SIGNERS_UPDATED'}})
  assert.ok(edits.length>=7&&!JSON.stringify(edits).includes('base64'))
  console.log('Signature controls verified: 15 models, 4 roles, revoked ink, permissions, stale edits and image checks')
  const before=await prisma.user.findMany({select:{id:true,role:true,accessCode:true,passwordHash:true},orderBy:{id:'asc'}})
  assert.equal((await request('/school-awards/catalog',{token:null})).status,401)
  assert.equal((await request('/school-awards/catalog',{token:token(ids.teacher,'teacher')})).status,403)
  assert.equal((await request('/school-awards/issue',{method:'POST',body:make('bookworm',[ids.student],{confirmedEligibility:false})})).status,400)
  assert.equal((await request('/school-awards/issue',{method:'POST',body:make('invented_award',[ids.student])})).status,400)
  assert.equal((await request('/school-awards/issue',{method:'POST',body:make('bookworm',[ids.parentA])})).status,409)
  assert.equal((await request('/school-awards/issue',{method:'POST',body:make('most_involved_parent',[ids.student])})).status,409)
  assert.equal((await request('/school-awards/issue',{method:'POST',body:make('bookworm',[ids.archived])})).status,409)
  assert.equal((await request('/school-awards/issue',{method:'POST',body:make('bookworm',[ids.student],{academicYear:'2026-2028'})})).status,400)
  const restoredArchive=await request('/school-awards/issue',{method:'POST',body:make('bookworm',[ids.archived],{includeArchived:true})});assert.equal(restoredArchive.status,200);assert((await prisma.user.findUnique({where:{id:'qa-awards-user-archived'},select:{accountBlockedAt:true}})).accountBlockedAt);assert.equal((await prisma.studentProfile.findUnique({where:{id:ids.archived},select:{status:true}})).status,'archived')
  await prisma.user.update({where:{id:ids.teacher},data:{permissions:['nexus:principal-workspace']}})
  assert.equal((await request('/school-awards/issue',{token:token(ids.teacher,'admin'),method:'POST',body:make('bookworm',[ids.student])})).status,403)
  await prisma.user.update({where:{id:ids.teacher},data:{permissions:[]}})
  const archivedAward=restoredArchive.data.data[0]
  const archivedSend=await request('/school-awards/'+archivedAward.id+'/deliver',{method:'POST',body:{requestId:randomUUID(),language:'fr',parentIds:[ids.parentA],confirmation:'SEND_AWARD'}});assert.equal(archivedSend.status,200)
  const archivedMail=await prisma.correspondenceLog.findFirst({where:{metadata:{path:['awardId'],equals:archivedAward.id}}})
  assert.equal(await deliveryRecipientUnavailable(archivedMail),false,'Explicit final award may reach an active parent without reactivating an archived learner')
  assert.equal(await deliveryRecipientUnavailable({...archivedMail,metadata:{...archivedMail.metadata,awardId:undefined}}),true,'Ordinary archived-learner mail stays blocked')
  assert.equal(await deliveryRecipientUnavailable({...archivedMail,metadata:{...archivedMail.metadata,certificateAttachmentSha256:'0'.repeat(64)}}),true,'An award exception requires the exact saved PDF')
  const realArchiveMetadata=(await prisma.auditLog.findUnique({where:{id:archivedAward.id},select:{metadata:true}})).metadata
  await prisma.auditLog.update({where:{id:archivedAward.id},data:{metadata:{...realArchiveMetadata,files:{en:{}}}}})
  assert.equal(await deliveryRecipientUnavailable({...archivedMail,metadata:{...archivedMail.metadata,receiptDocumentId:undefined,receiptFingerprint:undefined,certificateAttachmentSha256:undefined}}),true,'Incomplete evidence cannot bypass archival')
  await prisma.auditLog.update({where:{id:archivedAward.id},data:{metadata:realArchiveMetadata}})

  await prisma.user.update({where:{id:ids.parentA},data:{accountBlockedAt:new Date()}})
  assert.equal(await deliveryRecipientUnavailable(archivedMail),true,'Parent block always wins')
  await prisma.user.update({where:{id:ids.parentA},data:{accountBlockedAt:null}})
  const catalog=await request('/school-awards/catalog');assert.equal(catalog.status,200);assert.equal(catalog.data.data.definitions.length,12);assert(!catalog.data.data.students.some(row=>row.id===ids.archived))
  await prisma.studentProfile.update({where:{id:ids.k4},data:{status:'graduated'}})
  assert(!(await request('/school-awards/catalog')).data.data.students.some(row=>row.id===ids.k4))
  assert((await request('/school-awards/catalog?includeArchived=1')).data.data.students.find(row=>row.id===ids.k4).archived)
  await prisma.studentProfile.update({where:{id:ids.k4},data:{status:'active'}})
  for(const kind of ['high_school_honors','high_school_high_honors']){
    const invalidGrade=await request('/school-awards/issue',{method:'POST',body:make(kind,[ids.k4])})
    assert.equal(invalidGrade.status,409)
  }
  let bookworm,parentAward
  for(const definition of schoolAwardDefinitions){
   const payload=make(definition.kind,[definition.recipientType==='parent'?ids.parentA:ids.student])
   const result=await request('/school-awards/issue',{method:'POST',body:payload});assert.equal(result.status,200,JSON.stringify(result.data))
   const award=result.data.data[0]
   assert.equal(award.recipientType,definition.recipientType)
   assert.equal(award.recipientName,definition.recipientType==='parent'?'QA SAMPLE PARENT':'QA SAMPLE LEARNER')
   for(const language of['en','fr']){
    const pdf=await request('/school-awards/'+award.id+'/document?language='+language)
    assert.equal(pdf.status,200);assert.equal(pdf.data.subarray(0,5).toString(),'%PDF-')
    const path=proof+'/'+definition.kind+'-'+language+'.pdf';await writeFile(path,pdf.data)
    const m=(await prisma.auditLog.findUnique({where:{id:award.id},select:{metadata:true}})).metadata
    manifest.push({path,kind:definition.kind,language,name:award.recipientName,documentId:m.files[language].documentId,fingerprint:m.files[language].fingerprint})
    const verified=await request('/academic-records/certificates/verify?document='+m.files[language].documentId+'&fingerprint='+m.files[language].fingerprint,{token:null})
    assert.equal(verified.status,200,JSON.stringify(verified.data));assert.equal(verified.data.data.recipientName,award.recipientName);assert.equal(verified.data.data.recipientType,definition.recipientType)
   }
   const replay=await request('/school-awards/issue',{method:'POST',body:payload});assert.equal(replay.status,200);assert.equal(replay.data.data[0].id,award.id)
   const conflict=await request('/school-awards/issue',{method:'POST',body:{...payload,includeAuthentication:false}});assert.equal(conflict.status,409)
   if(definition.kind==='bookworm')bookworm=award
   if(definition.kind==='most_involved_parent')parentAward=award
  }
  await prisma.auditLog.upsert({where:{id:'academic-placement:2025-2026:'+ids.student},create:{id:'academic-placement:2025-2026:'+ids.student,action:'ANNUAL_PLACEMENT_SNAPSHOT',targetType:'AcademicPlacement',targetId:ids.student,metadata:{academicYear:'2025-2026',grade:'Grade 11',section:'B'}},update:{}})
  const past=await request('/school-awards/issue',{method:'POST',body:make('bookworm',[ids.student],{academicYear:'2025-2026'})});assert.equal(past.status,200);assert.equal(past.data.data[0].grade,'Grade 11 B')
  assert.equal((await prisma.studentProfile.findUnique({where:{id:ids.student},select:{grade:true}})).grade,'Grade 12')
  const simultaneous=make('kcs_spirit',[ids.k4]);const duplicates=await Promise.all([request('/school-awards/issue',{method:'POST',body:simultaneous}),request('/school-awards/issue',{method:'POST',body:simultaneous})]);assert.equal(duplicates[0].status,200);assert.equal(duplicates[1].status,200);assert.equal(duplicates[0].data.data[0].id,duplicates[1].data.data[0].id)
  const original=await request('/school-awards/'+bookworm.id+'/document?language=en')
  await prisma.user.update({where:{id:'qa-awards-user-g12'},data:{firstName:'CHANGED AFTER ISSUANCE'}})
  const retained=await request('/school-awards/'+bookworm.id+'/document?language=en');assert(original.data.equals(retained.data),'Issued PDF must remain immutable')
  await prisma.user.update({where:{id:'qa-awards-user-g12'},data:{firstName:'SAMPLE LEARNER'}})
  const recipients=await request('/school-awards/'+bookworm.id+'/recipients');assert.equal(recipients.status,200)
  assert.deepEqual(recipients.data.data.find(row=>row.id===ids.parentA).emails.sort(),['parent-a@example.invalid','extra-a@example.invalid','agent-a@example.invalid'].sort())
  const bad={requestId:randomUUID(),language:'fr',parentIds:[ids.parentC],confirmation:'SEND_AWARD'}
  assert.equal((await request('/school-awards/'+bookworm.id+'/deliver',{method:'POST',body:bad})).status,409)
  const send={requestId:randomUUID(),language:'fr',parentIds:[ids.parentA,ids.parentB],confirmation:'SEND_AWARD'}
  const delivered=await request('/school-awards/'+bookworm.id+'/deliver',{method:'POST',body:send});assert.equal(delivered.status,200,JSON.stringify(delivered.data));assert.equal(delivered.data.data.recipients,4)
  const rows=await prisma.correspondenceLog.findMany({where:{metadata:{path:['awardId'],equals:bookworm.id}},orderBy:{recipientEmail:'asc'}})
  assert.equal(rows.length,4)
  for(const row of rows){assert.equal(row.status,'QUEUED');assert.equal(row.metadata.language,'fr');assert.equal(row.metadata.documentLanguage,'en');assert.equal(row.metadata.certificateReceiptVersion,2);assert.equal(row.metadata.certificateAttachmentSha256,createHash('sha256').update(original.data).digest('hex'));assert(row.body.includes('QA SAMPLE LEARNER'));assert(!row.body.includes('receives the Most Involved Parent'))}
  const replay=await request('/school-awards/'+bookworm.id+'/deliver',{method:'POST',body:send});assert.equal(replay.status,200);assert.equal(await prisma.correspondenceLog.count({where:{metadata:{path:['awardId'],equals:bookworm.id}}}),4)
  const evidence=await request('/school-awards/'+bookworm.id+'/receipts');assert.equal(evidence.status,200);assert(evidence.data.data.every(row=>row.receiptState==='QUEUED'&&row.confirmationAvailable&&!row.confirmedAt))
  await prisma.user.update({where:{id:ids.parentB},data:{accountBlockedAt:new Date()}})
  assert.equal((await request('/school-awards/'+bookworm.id+'/deliver',{method:'POST',body:{...send,requestId:randomUUID()}})).status,409)
  await prisma.user.update({where:{id:ids.parentB},data:{accountBlockedAt:null}})
  assert.equal((await request('/school-awards/'+parentAward.id+'/deliver',{method:'POST',body:{...send,requestId:randomUUID(),parentIds:[ids.parentB]}})).status,409)
  const parentSend=await request('/school-awards/'+parentAward.id+'/deliver',{method:'POST',body:{...send,requestId:randomUUID(),parentIds:[ids.parentA]}});assert.equal(parentSend.status,200)
  const parentMessage=await prisma.correspondenceLog.findFirst({where:{metadata:{path:['awardId'],equals:parentAward.id}}});assert(parentMessage.body.includes('QA SAMPLE PARENT'));assert(!parentMessage.body.includes('QA SAMPLE LEARNER'));assert(parentMessage.body.includes('décernée à QA SAMPLE PARENT'));assert.equal(await deliveryRecipientUnavailable(parentMessage),false,'Parent award is about the parent, even when its receipt is linked to a graduated child')
  const after=await prisma.user.findMany({select:{id:true,role:true,accessCode:true,passwordHash:true},orderBy:{id:'asc'}});assert.deepEqual(after,before)
  const history=await request('/school-awards?academicYear=2026-2027');assert.equal(history.status,200);assert(history.data.data.some(row=>row.id===bookworm.id))
  const otherYear=await request('/school-awards?academicYear=2024-2025');assert.deepEqual(otherYear.data.data,[])
  for(const language of['en','fr'])for(const documentType of['attendance','completion','admission']){
   const common={academicYear:'2026-2027',language,includeAuthentication:true,principal:{name:'QA SAMPLE PRINCIPAL'},headOfSchool:{name:'QA SAMPLE HEAD'},issuedAt:new Date('2026-12-15T10:00:00Z')}
   const pdf=documentType==='admission'?await admissionCertificatePdf({...common,applicationNumber:'QA-ADMISSION',child:{firstName:'SAMPLE LEARNER',lastName:'QA',gradeApplying:'K4',studentNumber:'QA-K4-001'}}):await officialCertificatePdf({...common,studentId:ids.k4,studentNumber:'QA-K4-001',studentName:'QA SAMPLE LEARNER',grade:'K4',documentType})
   const path=proof+'/existing-'+documentType+'-'+language+'.pdf';await writeFile(path,pdf.buffer);manifest.push({path,kind:documentType,language,name:'QA SAMPLE LEARNER',documentId:pdf.documentId,fingerprint:pdf.fingerprint,admission:documentType==='admission'})
  }
  await writeFile(proof+'/pdf-manifest.json',JSON.stringify(manifest,null,2))
  await writeFile(proof+'/integration-results.json',JSON.stringify({passed:true,categories:12,pdfVariants:manifest.length,authorization:true,wrongRecipientRejected:true,idempotentIssue:true,concurrentIssue:true,savedPdfImmutable:true,englishMailAttachment:true,allFamilyEmails:true,queuedNotClaimedReceived:true,blockedParentRejected:true,parentAwardNamesParent:true,credentialsAndRolesUnchanged:true,historyScopedByYear:true},null,2))
 }finally{await servers.close()}
})
