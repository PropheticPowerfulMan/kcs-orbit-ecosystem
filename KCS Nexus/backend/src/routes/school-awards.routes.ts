import {signatureStudio,editSignatures,resolveCertificateSigners} from '../services/certificateSignatures.service.js'
import {Router} from 'express'
import {z} from 'zod'
import {authenticate,requireSuperAdmin,type AuthenticatedRequest} from '../middleware/auth.js'
import {ApiError,asyncHandler,success} from '../utils/api.js'
import {databaseActorId} from '../utils/databaseActor.js'
import {isSequentialAcademicYear} from '../utils/academicCycle.js'
import {schoolAwardKinds} from '../utils/schoolAwards.js'
import {schoolAwardCatalog,listSchoolAwards,issueSchoolAwards,schoolAwardPdf,schoolAwardRecipients,deliverSchoolAward,schoolAwardReceipts} from '../services/schoolAwards.service.js'
export const schoolAwardsRouter=Router()
schoolAwardsRouter.use(authenticate,requireSuperAdmin())
schoolAwardsRouter.use((_req,res,next)=>{res.setHeader('Cache-Control','private, no-store');next()})
const year=z.string().refine(isSequentialAcademicYear)
const awardId=z.string().min(1).max(100)
async function actor(req:AuthenticatedRequest){const id=await databaseActorId(req.user!.sub);if(!id)throw new ApiError(409,'ADMIN_AUDIT_UNAVAILABLE');return id}
schoolAwardsRouter.get('/signatures',asyncHandler(async(_req,res)=>success(res,await signatureStudio())))
schoolAwardsRouter.post('/signatures',asyncHandler(async(req:AuthenticatedRequest,res)=>success(res,await editSignatures(await actor(req),req.body))))
schoolAwardsRouter.get('/signatures/print',asyncHandler(async(req,res)=>{
 const kind=z.enum(['completion','attendance']).parse(req.query.kind)
 const ink=z.enum(['0','1']).parse(req.query.ink)
 return success(res,await resolveCertificateSigners(kind,ink==='1'))
}))
schoolAwardsRouter.get('/catalog',asyncHandler(async(req,res)=>success(res,await schoolAwardCatalog(req.query.includeArchived==='1'))))
schoolAwardsRouter.get('/',asyncHandler(async(req,res)=>success(res,await listSchoolAwards(year.parse(req.query.academicYear)))))
schoolAwardsRouter.post('/issue',asyncHandler(async(req:AuthenticatedRequest,res)=>{
 const input=z.object({requestId:z.string().uuid(),kind:z.enum(schoolAwardKinds),academicYear:year,recipientIds:z.array(z.string().min(1).max(100)).min(1).max(25),confirmedEligibility:z.literal(true),includeArchived:z.boolean().default(false),includeAuthentication:z.boolean().default(true)}).parse(req.body)
 return success(res,await issueSchoolAwards(await actor(req),input),'School awards issued')
}))
schoolAwardsRouter.get('/:id/document',asyncHandler(async(req,res)=>{
 const {buffer,filename}=await schoolAwardPdf(awardId.parse(req.params.id),z.enum(['fr','en']).default('en').parse(req.query.language))
 res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',"inline; filename*=UTF-8''"+encodeURIComponent(filename));return res.send(buffer)
}))
schoolAwardsRouter.get('/:id/recipients',asyncHandler(async(req,res)=>success(res,await schoolAwardRecipients(awardId.parse(req.params.id)))))
schoolAwardsRouter.get('/:id/receipts',asyncHandler(async(req,res)=>success(res,await schoolAwardReceipts(awardId.parse(req.params.id)))))
schoolAwardsRouter.post('/:id/deliver',asyncHandler(async(req:AuthenticatedRequest,res)=>{
 const input=z.object({requestId:z.string().uuid(),language:z.enum(['fr','en']),parentIds:z.array(z.string().min(1).max(100)).min(1).max(10),confirmation:z.literal('SEND_AWARD')}).parse(req.body)
 return success(res,await deliverSchoolAward(await actor(req),awardId.parse(req.params.id),input),'School award queued for delivery')
}))
