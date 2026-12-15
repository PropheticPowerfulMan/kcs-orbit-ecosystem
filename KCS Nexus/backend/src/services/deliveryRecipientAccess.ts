import { prisma } from '../config/prisma.js'

// Final awards are explicit SuperAdmin documents, never a general messaging exemption.
// Keep blocked parents blocked; require a current family link and the exact saved PDF.
async function permitsFinalSchoolAward(studentId:string,recipientId:unknown,metadata:Record<string,unknown>,status:string){
 if(typeof recipientId!=='string'||metadata.documentType!=='certificate'||typeof metadata.awardId!=='string'||!/^school-award-[a-f0-9-]{36}$/.test(metadata.awardId))return false
 const row=await prisma.auditLog.findFirst({where:{id:metadata.awardId,action:'SCHOOL_AWARD_ISSUED',targetType:'SchoolAward'},select:{metadata:true}})
 const value=row?.metadata as {studentId?:string;recipientType?:string;recipientId?:string;kind?:string;archivedRecipientApproved?:boolean;files?:{en?:{documentId?:string;fingerprint?:string;sha256?:string}}}|null|undefined
 const file=value?.files?.en
 if(!file||typeof file.documentId!=='string'||!/^KCS-AWD-[0-9]{8}-[A-F0-9]+$/.test(file.documentId)||typeof file.fingerprint!=='string'||!/^[A-F0-9]{64}$/.test(file.fingerprint)||typeof file.sha256!=='string'||!/^[a-f0-9]{64}$/.test(file.sha256)||value?.studentId!==studentId||file.documentId!==metadata.receiptDocumentId||file.fingerprint!==metadata.receiptFingerprint||file.sha256!==metadata.certificateAttachmentSha256||value.kind!==metadata.certificateType)return false
 if(!await prisma.parentStudentLink.findFirst({where:{studentId,parentId:recipientId},select:{id:true}}))return false
 if(value.recipientType==='parent')return value.kind==='most_involved_parent'&&value.recipientId===recipientId
 return value.recipientType==='student'&&value.recipientId===studentId&&(status.toLowerCase()==='graduated'||value.archivedRecipientApproved===true)
}

export async function deliveryRecipientUnavailable(row:{studentId?:string|null;recipientEmail?:string|null;metadata:unknown}) {
 const m=(row.metadata&&typeof row.metadata==='object'?row.metadata:{}) as Record<string,unknown>
 if(typeof m.valueWordAssignmentId==='string'){const a=await prisma.valueWordAssignment.findUnique({where:{id:m.valueWordAssignmentId},select:{status:true,notificationRevision:true,startsAt:true,speakerReference:true}});if(!a||a.status!=='PUBLISHED'||a.notificationRevision!==m.valueWordRevision||a.startsAt<=new Date()||a.speakerReference!==m.recipientId)return true}
 if(typeof m.recipientId==='string') {
  const u=await prisma.user.findUnique({where:{id:m.recipientId},select:{accountBlockedAt:true}})
  if(!u||u.accountBlockedAt)return true
 }else if(row.recipientEmail&&await prisma.user.count({where:{email:{equals:row.recipientEmail,mode:'insensitive'},accountBlockedAt:{not:null}}}))return true
 if(row.studentId) {
  const learner=await prisma.studentProfile.findUnique({where:{id:row.studentId},select:{status:true,archive:{select:{id:true}},user:{select:{accountBlockedAt:true}}}})
  if(!learner)return true
  if(learner.archive||learner.user.accountBlockedAt||['archived','dismissed','expelled','deleted','graduated','inactive'].includes(learner.status.toLowerCase()))return !await permitsFinalSchoolAward(row.studentId,m.recipientId,m,learner.status)
 }
 return false
}
