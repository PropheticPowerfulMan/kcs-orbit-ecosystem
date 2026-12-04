import {Router} from 'express'
import multer from 'multer'
import {z} from 'zod'
import {Prisma} from '@prisma/client'
import {prisma} from '../config/prisma.js'
import {authenticate,requireRoles} from '../middleware/auth.js'
import {ApiError,asyncHandler,success} from '../utils/api.js'
import {sendSchoolMail} from '../utils/mail.js'
import {SUBMISSION_FILE_LIMIT,submissionHash,storeSubmissionFiles,removeSubmissionFiles,readSubmissionFile,type PrivateSubmissionFile} from '../utils/privateSubmissionFiles.js'
const OFFICIAL_SCHOOL_EMAIL='kinshasachristianschool@gmail.com'
const schema=z.object({name:z.string().trim().min(2).max(160),email:z.string().trim().email().max(254),phone:z.string().trim().max(50).optional(),subject:z.string().trim().min(2).max(200),message:z.string().trim().min(10).max(12000),requestId:z.string().uuid().optional()})
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:SUBMISSION_FILE_LIMIT,files:3,fields:8,fieldSize:16000}})
const key=(id:string)=>'contact-files-'+id
export const contactRouter=Router()
const received=async(id:string)=>{
 const message=await prisma.contactMessage.findUnique({where:{id}})
 if(!message)throw new ApiError(404,'Message not found')
 const row=await prisma.auditLog.findUnique({where:{id:key(id)},select:{metadata:true}}),details=row?.metadata as unknown as {attachments?:PrivateSubmissionFile[];emailDelivery?:unknown}|null
 return {message,reference:'CONTACT-'+message.id,attachments:(details?.attachments??[]).map(({filename,...file})=>({...file,url:'/api/contact/'+id+'/attachments/'+file.id})),emailDelivery:details?.emailDelivery??{sent:false,reason:'PENDING'}}
}
contactRouter.get('/',authenticate,requireRoles('admin'),asyncHandler(async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');const input=z.object({page:z.coerce.number().int().min(1).default(1),q:z.string().trim().max(160).default('')}).parse(req.query)
 const where:Prisma.ContactMessageWhereInput=input.q?{OR:['name','email','subject','message'].map(field=>({[field]:{contains:input.q,mode:'insensitive'}}))}:{}
 const [messages,total]=await Promise.all([prisma.contactMessage.findMany({where,orderBy:{createdAt:'desc'},skip:(input.page-1)*20,take:20}),prisma.contactMessage.count({where})])
 const records=await prisma.auditLog.findMany({where:{id:{in:messages.map(m=>key(m.id))}},select:{targetId:true,metadata:true}}),details=new Map(records.map(row=>[row.targetId,row.metadata as unknown as {attachments?:PrivateSubmissionFile[];emailDelivery?:unknown}]))
 return success(res,{items:messages.map(message=>({...message,reference:'CONTACT-'+message.id,attachments:(details.get(message.id)?.attachments??[]).map(({filename,...file})=>({...file,url:'/api/contact/'+message.id+'/attachments/'+file.id})),emailDelivery:details.get(message.id)?.emailDelivery??null})),total,page:input.page,pageSize:20})
}))
contactRouter.get('/:id',authenticate,requireRoles('admin'),asyncHandler(async(req,res)=>{res.setHeader('Cache-Control','private, no-store');const data=await received(String(req.params.id));return success(res,{...data.message,reference:data.reference,attachments:data.attachments,emailDelivery:data.emailDelivery})}))
contactRouter.get('/:id/attachments/:fileId',authenticate,requireRoles('admin'),asyncHandler(async(req,res)=>{const data=await received(String(req.params.id)),row=await prisma.auditLog.findUnique({where:{id:key(data.message.id)},select:{metadata:true}}),file=(row?.metadata as unknown as {attachments?:PrivateSubmissionFile[]})?.attachments?.find(f=>f.id===req.params.fileId);if(!file)throw new ApiError(404,'Attachment not found');const buffer=await readSubmissionFile('contact',file.filename);res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Type',file.mime);res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(file.name));res.send(buffer)}))
contactRouter.post('/',(req,res,next)=>upload.array('attachments',3)(req,res,error=>next(error?new ApiError((error as {code?:string}).code==='LIMIT_FILE_SIZE'?413:400,'Invalid attachment selection or size / Vérifiez le nombre et la taille des pièces jointes'):undefined)),asyncHandler(async(req,res)=>{
 const {requestId,...payload}=schema.parse(req.body),files=(req.files||[])as Express.Multer.File[]
 if(files.reduce((n,f)=>n+f.buffer.length,0)>12*1024*1024)throw new ApiError(400,'Attachments must total at most 12 MB / Maximum 12 Mo de pièces jointes au total')
 const hash=submissionHash(payload,files),receiptId=requestId?'contact-request-'+requestId:null
 const prior=receiptId?await prisma.auditLog.findUnique({where:{id:receiptId},select:{metadata:true,targetId:true}}):null
 if(prior){if((prior.metadata as {hash?:string}|null)?.hash!==hash)throw new ApiError(409,'This submission reference already contains a different message');return success(res,await received(prior.targetId!),'Message already received',200)}
 const stored=await storeSubmissionFiles('contact',files)
 let message
 try{message=await prisma.$transaction(async tx=>{
  const created=await tx.contactMessage.create({data:payload})
  await tx.auditLog.create({data:{id:key(created.id),action:'CONTACT_MESSAGE_RECEIVED',targetType:'ContactMessage',targetId:created.id,metadata:{attachments:stored,emailDelivery:{sent:false,reason:'PENDING'}} as unknown as Prisma.InputJsonValue}})
  if(receiptId)await tx.auditLog.create({data:{id:receiptId,action:'CONTACT_SUBMISSION_RECEIPT',targetType:'ContactMessage',targetId:created.id,metadata:{hash}}})
  return created
 })}catch(error){await removeSubmissionFiles('contact',stored);if(receiptId&&(error as {code?:string}).code==='P2002'){const receipt=await prisma.auditLog.findUnique({where:{id:receiptId}});if((receipt?.metadata as {hash?:string}|null)?.hash===hash&&receipt?.targetId)return success(res,await received(receipt.targetId),'Message already received',200)}throw error}
 await prisma.notification.createMany({data:(await prisma.user.findMany({where:{role:'ADMIN'},select:{id:true}})).map(admin=>({userId:admin.id,title:'Contact KCS · '+payload.subject,message:payload.name+' · '+stored.length+' pièce(s) jointe(s) / attachment(s)',type:'MESSAGE' as const,link:'/admin/communications?contact='+message.id}))}).catch(()=>undefined)
 const lines=[`Reference: CONTACT-${message.id}`,`Name: ${payload.name}`,`Email: ${payload.email}`,`Phone: ${payload.phone||'Not provided'}`,`Subject: ${payload.subject}`,'',payload.message]
 const mail=await sendSchoolMail({to:OFFICIAL_SCHOOL_EMAIL,replyTo:payload.email,subject:'KCS contact message - '+payload.subject,text:lines.join('\n'),attachments:files.map((file,i)=>({filename:stored[i].name,content:file.buffer,contentType:stored[i].mime}))})
 await prisma.auditLog.update({where:{id:key(message.id)},data:{metadata:{attachments:stored,emailDelivery:mail} as unknown as Prisma.InputJsonValue}})
 return success(res,await received(message.id),'Message received',201)
}))
