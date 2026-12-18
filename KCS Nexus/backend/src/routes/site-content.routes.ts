import {publishedFields,visualFields,editorFields} from '../utils/sitePublication.js'
import {Router} from 'express'
import {z} from 'zod'
import {prisma} from '../config/prisma.js'
import {authenticate,requireWebsiteManager,type AuthenticatedRequest} from '../middleware/auth.js'
import {asyncHandler,ApiError,success} from '../utils/api.js'
import {databaseActorId} from '../utils/databaseActor.js'
export const siteContentRouter=Router()
export const sitePages=['home','about','academics','admissions','news','gallery','contact','school-handbook','shared'] as const
const pageSchema=z.enum(sitePages),languageSchema=z.enum(['fr','en'])
const valueSchema=z.object({kind:z.enum(['text','image','background','link']),original:z.string().max(8000),value:z.string().max(8000)}).strict().superRefine((field,ctx)=>{if(field.kind!=='text'&&!(/^(https:\/\/|\/(?!\/)|mailto:|tel:|#)/i.test(field.value)&&!/[\u0000-\u001f]/.test(field.value)))ctx.addIssue({code:'custom',message:'Use an HTTPS, school-relative, mailto, tel or anchor URL'});if((field.kind==='image'||field.kind==='background')&&!/^(https:\/\/|\/(?!\/))/i.test(field.value))ctx.addIssue({code:'custom',message:'Choose an HTTPS image or an uploaded KCS image'})})
const fieldsSchema=z.record(z.string().regex(/^[a-zA-Z0-9:._-]{1,220}$/),valueSchema).refine(fields=>Object.keys(fields).length<=800,'At most 800 editable fields per page').refine(fields=>JSON.stringify(fields).length<=500000,'Page content exceeds the allowed size')
const empty=()=>({revision:0,draft:{en:{},fr:{}},published:{en:{},fr:{}},publishedAt:null})
const key=(page:string)=>'nexus-public-site-'+page
siteContentRouter.get('/publication-status',asyncHandler(async(_req,res)=>{res.setHeader('Cache-Control','no-store');const state=await prisma.auditLog.findUnique({where:{id:'nexus-publication-catalog-v1'},select:{id:true}});return success(res,{managed:Boolean(state)})}))
siteContentRouter.get('/',asyncHandler(async(req,res)=>{
 const page=pageSchema.parse(req.query.page),language=languageSchema.parse(req.query.language)
 const rows=await prisma.auditLog.findMany({where:{id:{in:[key(page),key('shared')]}},select:{id:true,metadata:true}})
 const resolved=await Promise.all(rows.sort((a,b)=>a.id===key('shared')?-1:b.id===key('shared')?1:0).map(async row=>{
  const state=row.metadata as any
  const latest=state.visuals===undefined?await prisma.auditLog.findFirst({where:{action:'PUBLIC_SITE_PUBLISH',targetType:'SitePage',targetId:row.id.slice('nexus-public-site-'.length)},orderBy:{createdAt:'desc'},select:{metadata:true}}):null
  return publishedFields(state,language,(latest?.metadata as any)?.language||'en')
 }))
 res.setHeader('Cache-Control','no-store, max-age=0')
 return success(res,{fields:Object.assign({},...resolved)})
}))
siteContentRouter.get('/manage',authenticate,requireWebsiteManager(),asyncHandler(async(_req,res)=>{
 const rows=await prisma.auditLog.findMany({where:{id:{in:sitePages.map(key)}},select:{id:true,metadata:true}})
 const states=await Promise.all(sitePages.map(async page=>{
  const state={...empty(),...((rows.find(row=>row.id===key(page))?.metadata??{}) as object)} as any
  const latest=state.visuals===undefined?await prisma.auditLog.findFirst({where:{action:'PUBLIC_SITE_PUBLISH',targetType:'SitePage',targetId:page},orderBy:{createdAt:'desc'},select:{metadata:true}}):null
  const last=(latest?.metadata as any)?.language||state.lastPublishedLanguage||'en'
  return{page,...state,draft:{en:editorFields(state,'en',last),fr:editorFields(state,'fr',last)}}
 }))
 res.setHeader('Cache-Control','private, no-store')
 return success(res,states)
}))
siteContentRouter.put('/:page',authenticate,requireWebsiteManager(),asyncHandler(async(req:AuthenticatedRequest,res)=>{
 const page=pageSchema.parse(req.params.page),input=z.object({revision:z.number().int().min(0),language:languageSchema,action:z.enum(['draft','publish','restore']),fields:fieldsSchema}).strict().parse(req.body),actorId=await databaseActorId(req.user!.sub)
 const companion=page==='about'?'home':page==='home'?'about':null
 const vision=input.fields['school.vision']
 if(companion&&vision&&(vision.kind!=='text'||!vision.value.trim()))throw new ApiError(400,'Enter a vision statement.')
 const state=await prisma.$transaction(async tx=>{
  // Both pages share the same vision. Serialize changes in either direction.
  await tx.$queryRawUnsafe('SELECT 1 FROM pg_advisory_xact_lock(hashtext($1))',companion?'school.vision':key(page))
  const previous=await tx.auditLog.findUnique({where:{id:key(page)},select:{metadata:true}}),old={...empty(),...(previous?.metadata as object||{})} as any;if(old.revision!==input.revision)throw new ApiError(409,'This page changed in another session. Reload before saving.');const draft={...old.draft,[input.language]:input.action==='restore'?publishedFields(old,input.language,old.lastPublishedLanguage||'en'):input.fields};const next={...old,revision:old.revision+1,draft,published:input.action==='publish'?{...old.published,[input.language]:input.fields}:old.published,publishedAt:input.action==='publish'?new Date().toISOString():old.publishedAt,...(input.action==='publish'?{visuals:visualFields(input.fields),lastPublishedLanguage:input.language}:{})};
  if(companion&&input.action==='publish'&&vision&&old.published?.[input.language]?.['school.vision']?.value!==vision.value){
   const sibling=await tx.auditLog.findUnique({where:{id:key(companion)},select:{metadata:true}})
   const before={...empty(),...(sibling?.metadata as object||{})} as any
   const lang=input.language
   const draftVision=before.draft?.[lang]?.['school.vision']
   const preserveDraft=draftVision&&draftVision.value!==before.published?.[lang]?.['school.vision']?.value
   const sync=(map:any)=>({...map,[lang]:{...map?.[lang],'school.vision':vision}})
   const after={...before,revision:before.revision+1,published:sync(before.published),draft:preserveDraft?before.draft:sync(before.draft),publishedAt:next.publishedAt}
   await tx.auditLog.upsert({where:{id:key(companion)},create:{id:key(companion),actorId,action:'PUBLIC_SITE_CONTENT',targetType:'SitePage',targetId:companion,metadata:after},update:{actorId,metadata:after}})
   await tx.auditLog.create({data:{actorId,action:'PUBLIC_SITE_VISION_SYNC',targetType:'SitePage',targetId:companion,metadata:{language:lang,previous:before,next:after}}})
  }
  await tx.auditLog.upsert({where:{id:key(page)},create:{id:key(page),actorId,action:'PUBLIC_SITE_CONTENT',targetType:'SitePage',targetId:page,metadata:next},update:{actorId,metadata:next}});await tx.auditLog.create({data:{actorId,action:'PUBLIC_SITE_'+input.action.toUpperCase(),targetType:'SitePage',targetId:page,metadata:{language:input.language,previous:old,next}}});return next});return success(res,{page,...state},'Site content saved and audited')
}))
