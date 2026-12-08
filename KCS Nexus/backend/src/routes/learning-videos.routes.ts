import {Router,raw,type Response} from 'express';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,open,stat,readdir,unlink,truncate} from 'node:fs/promises';
import {Prisma} from '@prisma/client';
import jwt from 'jsonwebtoken';
import {z} from 'zod';
import {prisma} from '../config/prisma.js';
import {env} from '../config/env.js';
import {ApiError,asyncHandler,success} from '../utils/api.js';
import type {AuthenticatedRequest} from '../middleware/auth.js';
import {uploadPath} from '../utils/uploadStorage.js';
import {supportedMediaType,validateMediaUpload,MAX_VIDEO_UPLOAD_BYTES} from '../utils/mediaUpload.js';
import {assertMediaUploadSpace} from '../services/mediaUpload.service.js';
import {assertAccountAccess} from '../services/accountAccess.service.js';
import {remoteActor,lessonAccess,type RemoteActor} from '../services/remoteLearning.service.js';
import {academicPeriodAccess,assertAcademicPeriodOpen,lockAcademicYears} from '../services/academicPeriodAccess.service.js';
import {academicCalendars} from '../services/reportAttendance.service.js';
import {MEETING_TERM,meetingSnapshot} from '../utils/meetingPolicy.js';

const CHUNK=1024*1024,RESERVE=256*1024*1024,DAY=86400000,MARKER='KCS_PRIVATE_LEARNING_VIDEO_V1\n';
const partsRoot=uploadPath('.learning-video-parts'),videoRoot=uploadPath('.learning-videos');
const uuid=z.string().uuid(),mime=z.enum(['video/mp4','video/webm']);
const chunkSchema=z.object({offset:z.number().int().nonnegative(),bytes:z.number().int().positive().max(CHUNK),sha256:z.string().regex(/^[a-f0-9]{64}$/)});
const metaSchema=z.object({id:uuid,ownerId:z.string().min(1),lessonId:z.string().min(1),name:z.string().min(1).max(180),mime,totalBytes:z.number().int().min(16).max(MAX_VIDEO_UPLOAD_BYTES),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),offset:z.number().int().nonnegative(),chunks:z.array(chunkSchema).max(500),createdAt:z.number(),updatedAt:z.number()});
type Meta=z.infer<typeof metaSchema>;
const partPath=(id:string)=>partsRoot+'/'+uuid.parse(id)+'.part';
const metaPath=(id:string)=>partsRoot+'/'+uuid.parse(id)+'.json';
const finalPath=(m:Pick<Meta,'id'|'mime'>)=>videoRoot+'/'+uuid.parse(m.id)+(m.mime==='video/mp4'?'.mp4':'.webm');
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const directories=async()=>{await mkdir(partsRoot,{recursive:true,mode:0o700});await mkdir(videoRoot,{recursive:true,mode:0o700})};
async function writeMeta(m:Meta){const temp=metaPath(m.id)+'.'+randomUUID()+'.tmp';try{await writeFile(temp,JSON.stringify(m),{flag:'wx',mode:0o600});await rename(temp,metaPath(m.id))}finally{await unlink(temp).catch(()=>{})}}
function storedMeta(resource:{bytes:Buffer;mime:string}):Meta|null{
 if(!resource.mime.startsWith('video/')||resource.bytes.length>256*1024||!resource.bytes.subarray(0,MARKER.length).equals(Buffer.from(MARKER)))return null;
 try{return metaSchema.parse(JSON.parse(resource.bytes.subarray(MARKER.length).toString('utf8')))}catch{return null}
}
async function state(id:string):Promise<{meta:Meta;complete:boolean}>{
 const resource=await prisma.remoteResource.findUnique({where:{id}});
 const saved=resource&&storedMeta(resource);if(saved)return{meta:saved,complete:true};
 try{return{meta:metaSchema.parse(JSON.parse(await readFile(metaPath(id),'utf8'))),complete:false}}catch{throw new ApiError(410,'The temporary upload expired. Select the file again / Le téléversement temporaire a expiré. Sélectionnez le fichier à nouveau')}
}
async function locked<T>(id:string,fn:(tx:Prisma.TransactionClient)=>Promise<T>){
 return prisma.$transaction(async tx=>{await tx.$queryRaw(Prisma.sql`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${'kcs-private-video:'+id}))`);return fn(tx)},{timeout:15000,maxWait:10000});
}
async function owned(a:RemoteActor,id:string){
 const s=await state(uuid.parse(id));if(s.meta.ownerId!==a.id)throw new ApiError(403,'This upload belongs to another account / Ce téléversement appartient à un autre compte');
 await lessonAccess(a,s.meta.lessonId,true);return s;
}
const summary=(s:{meta:Meta;complete:boolean})=>({id:s.meta.id,name:s.meta.name,offset:s.meta.offset,totalBytes:s.meta.totalBytes,chunkBytes:CHUNK,chunks:s.meta.chunks,complete:s.complete,resourceId:s.complete?s.meta.id:null});
let activeChunks=0;
const chunkSlot=(_req:AuthenticatedRequest,res:Response,next:()=>void)=>{
 if(activeChunks>=2)throw new ApiError(429,'Two video blocks are transferring. Retry shortly / Deux blocs vidéo sont en cours. Réessayez dans un instant');
 activeChunks++;let released=false;const release=()=>{if(!released){released=true;activeChunks--}};res.once('finish',release);res.once('close',release);next();
};
async function verifyFile(m:Meta,file:string){
 const f=await open(file,'r');const digest=createHash('sha256');try{
  const info=await f.stat();if(info.size!==m.totalBytes)throw new ApiError(409,'Video size is not confirmed / La taille de la vidéo n’est pas confirmée');
  const header=Buffer.alloc(16);await f.read(header,0,16,0);
  if(!validateMediaUpload({originalname:m.name,mimetype:m.mime,buffer:header,size:m.totalBytes} as Express.Multer.File))throw new ApiError(415,'Use a valid MP4 or WebM video / Utilisez une vidéo MP4 ou WebM valide');
  const buffer=Buffer.alloc(CHUNK);let offset=0;
  for(const c of m.chunks){
   if(c.offset!==offset)throw new ApiError(409,'Video blocks are incomplete / Les blocs vidéo sont incomplets');
   let received=0;while(received<c.bytes){const n=await f.read(buffer,received,c.bytes-received,c.offset+received);if(!n.bytesRead)throw new ApiError(409,'Video block unavailable');received+=n.bytesRead}
   const bytes=buffer.subarray(0,c.bytes);if(hash(bytes)!==c.sha256)throw new ApiError(409,'Video integrity check failed. Select the file again / Vérification de la vidéo échouée. Sélectionnez le fichier à nouveau');
   digest.update(bytes);offset+=c.bytes;
  }
  if(offset!==m.totalBytes)throw new ApiError(409,'Finish all video blocks first / Terminez tous les blocs vidéo');
  return digest.digest('hex');
 }finally{await f.close()}
}
export function registerLearningVideoRoutes(router:Router){
 router.post('/lessons/:id/video-uploads',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),{lesson}=await lessonAccess(a,String(req.params.id),true);
  const body=z.object({name:z.string().trim().min(1).max(180),mime,totalBytes:z.number().int().min(16).max(MAX_VIDEO_UPLOAD_BYTES),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),uploadId:uuid.optional()}).parse(req.body);
  body.name=body.name.replace(/[\x00-\x1f\/\\]/g,'_');
  if(!supportedMediaType(body.name,body.mime))throw new ApiError(415,'Choose an MP4 or WebM video / Choisissez une vidéo MP4 ou WebM');
  if(body.uploadId){const s=await owned(a,body.uploadId);if(s.meta.lessonId!==lesson.id||s.meta.fingerprint!==body.fingerprint||s.meta.totalBytes!==body.totalBytes||s.meta.name!==body.name||s.meta.mime!==body.mime)throw new ApiError(409,'Select the original file to resume / Sélectionnez le fichier original pour reprendre');return success(res,summary(s))}
  if(lesson.term!==MEETING_TERM)assertAcademicPeriodOpen(await academicPeriodAccess(prisma,a.reference),lesson.academicYear,lesson.term);
  await directories();await assertMediaUploadSpace(CHUNK+RESERVE,req.get('x-ui-language'));
  const id=randomUUID(),now=Date.now(),meta:Meta={...body,id,ownerId:a.id,lessonId:lesson.id,offset:0,chunks:[],createdAt:now,updatedAt:now};
  const file=await open(partPath(id),'wx',0o600);await file.close();
  try{await writeMeta(meta)}catch(error){await unlink(partPath(id)).catch(()=>{});throw error}
  return success(res,summary({meta,complete:false}),undefined,201);
 }));
 router.get('/video-uploads/:id',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),id=uuid.parse(req.params.id);
  return success(res,await locked(id,async()=>{const s=await owned(a,id);if(!s.complete){s.meta.updatedAt=Date.now();await writeMeta(s.meta)}return summary(s)}));
 }));
 router.put('/video-uploads/:id/part',asyncHandler(async(req:AuthenticatedRequest,res,next)=>{const a=await remoteActor(req);await owned(a,uuid.parse(req.params.id));res.locals.videoActor=a;next()}),chunkSlot,raw({type:'application/octet-stream',limit:CHUNK}),asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=res.locals.videoActor as RemoteActor,id=uuid.parse(req.params.id),offset=z.coerce.number().int().nonnegative().parse(req.get('x-upload-offset')),bytes=req.body;
  if(!Buffer.isBuffer(bytes)||!bytes.length)throw new ApiError(400,'Choose a video block');
  const sha256=hash(bytes);
  const result=await locked(id,async()=>{
   const s=await owned(a,id),m=s.meta,old=m.chunks.find(c=>c.offset===offset);
   if(offset<m.offset){if(!old||old.bytes!==bytes.length||old.sha256!==sha256)throw new ApiError(409,'A different block was supplied. Select the original file / Le bloc diffère. Sélectionnez le fichier original');return{offset:m.offset,complete:s.complete}}
   if(s.complete||offset!==m.offset||offset%CHUNK!==0||bytes.length!==Math.min(CHUNK,m.totalBytes-offset))throw new ApiError(409,'Refresh the upload position / Actualisez la position du téléversement');
   await assertMediaUploadSpace(bytes.length+RESERVE,req.get('x-ui-language'));
   const info=await stat(partPath(id));if(info.size<m.offset)throw new ApiError(409,'The temporary file is incomplete. Restart this upload / Fichier temporaire incomplet. Recommencez');
   if(info.size>m.offset)await truncate(partPath(id),m.offset);
   const f=await open(partPath(id),'r+');try{let written=0;while(written<bytes.length){const r=await f.write(bytes,written,bytes.length-written,offset+written);if(!r.bytesWritten)throw new Error('Video storage unavailable');written+=r.bytesWritten}await f.sync()}catch(error){await f.truncate(m.offset).catch(()=>{});throw error}finally{await f.close()}
   m.chunks.push({offset,bytes:bytes.length,sha256});m.offset+=bytes.length;m.updatedAt=Date.now();await writeMeta(m);
   return{offset:m.offset,complete:false};
  });return success(res,result);
 }));
 router.post('/video-uploads/:id/complete',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),id=uuid.parse(req.params.id),initial=await owned(a,id);
  if(initial.complete)return success(res,{id,name:initial.meta.name,mime:initial.meta.mime});
  if(initial.meta.offset!==initial.meta.totalBytes)throw new ApiError(409,'Upload is incomplete / Téléversement incomplet');
  const m=initial.meta;let source=partPath(id);if(!await stat(source).catch(()=>null))source=finalPath(m);
  let checksum:string|undefined;try{checksum=await verifyFile(m,source)}catch(error:any){if(error?.code!=='ENOENT')throw error}
  const calendars=await academicCalendars();
  const result=await locked(id,async tx=>{
   const current=await owned(a,id);if(current.complete)return{id,name:current.meta.name,mime:current.meta.mime};
   const {lesson}=await lessonAccess(a,m.lessonId,true);await assertAccountAccess(a.id);
   if(lesson.term!==MEETING_TERM){await lockAcademicYears(tx,[lesson.academicYear]);assertAcademicPeriodOpen(await academicPeriodAccess(tx,a.reference,calendars),lesson.academicYear,lesson.term)}
   if(!checksum)throw new ApiError(409,'Confirm this upload again / Confirmez de nouveau ce téléversement');
   if(await tx.remoteResource.count({where:{lessonId:m.lessonId}})>=10)throw new ApiError(409,'Maximum 10 resources per session / Maximum 10 ressources par séance');
   await directories();if(source!==finalPath(m))await rename(source,finalPath(m));
   const size=(await stat(finalPath(m))).size;if(size!==m.totalBytes)throw new ApiError(409,'Video storage was not confirmed');
   const record=await tx.remoteResource.create({data:{id,lessonId:m.lessonId,name:m.name,mime:m.mime,bytes:Buffer.from(MARKER+JSON.stringify(m))},select:{id:true,name:true,mime:true}});
   const recipients=lesson.courseId?await tx.user.findMany({where:{accountBlockedAt:null,studentProfile:{status:{equals:'active',mode:'insensitive'},enrollments:{some:{courseId:lesson.courseId}}}},select:{id:true,role:true}}):await tx.user.findMany({where:{id:{in:meetingSnapshot(lesson.courseSnapshot)?.participantIds||[]},accountBlockedAt:null},select:{id:true,role:true}});
   if(recipients.length)await tx.notification.createMany({data:recipients.filter(u=>u.id!==a.id).map(u=>({userId:u.id,title:'KCS · Learning video / Vidéo pédagogique',message:a.name+' · '+lesson.title+' · '+m.name,link:(u.role==='ADMIN'?'/admin':'/portal/'+u.role.toLowerCase())+'/distance-learning?'+(lesson.courseId?'view=videos&videoLesson='+lesson.id:'view=meetings&meeting='+lesson.id),type:'INFO' as const}))});
   await tx.auditLog.create({data:{actorId:a.id,action:'REMOTE_VIDEO_PUBLISHED',targetType:'RemoteResource',targetId:id,metadata:{lessonId:m.lessonId,bytes:m.totalBytes,sha256:checksum}}});
   return record;
  });return success(res,result,'Video saved and access verified / Vidéo enregistrée et accès vérifié',201);
 }));
 router.post('/resources/:id/playback',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),resource=await prisma.remoteResource.findFirst({where:{id:String(req.params.id),mime:{in:['video/mp4','video/webm']}}});
  if(!resource||!storedMeta(resource))throw new ApiError(404,'Video unavailable / Vidéo indisponible');
  await lessonAccess(a,resource.lessonId);await stat(finalPath({id:resource.id,mime:resource.mime as Meta['mime']}));
  const mode=z.enum(['view','download']).default('view').parse(req.body.mode);
  const ticket=jwt.sign({sub:a.id,reference:a.reference,workspace:req.user!.role,resourceId:resource.id,purpose:'PRIVATE_LEARNING_VIDEO',mode,issuedAtMs:Date.now()},env.JWT_SECRET,{algorithm:'HS256',expiresIn:'30m',issuer:'KCS_NEXUS',audience:'KCS_PRIVATE_LEARNING_VIDEO'});
  return success(res,{url:(process.env.PUBLIC_API_BASE_PATH||'/api')+'/learning/resource-media/'+resource.id+'?ticket='+encodeURIComponent(ticket),expiresAt:new Date(Date.now()+30*60000).toISOString()});
 }));
}
export async function sendStoredLearningVideo(res:Response,resource:{id:string;mime:string;name:string;bytes:Buffer},mode='view'){
 const m=storedMeta(resource);if(!m||m.id!==resource.id)throw new ApiError(409,'Video storage is not confirmed');
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 res.setHeader('Content-Disposition',(mode==='download'?'attachment':'inline')+"; filename*=UTF-8''"+encodeURIComponent(resource.name).replace(/'/g,'%27'));
 res.type(resource.mime);await new Promise<void>((resolve,reject)=>res.sendFile(finalPath(m),{dotfiles:'allow',cacheControl:false,acceptRanges:true},error=>error?reject(error):resolve()));
}
export const learningResourceMediaRouter=Router();
learningResourceMediaRouter.get('/:id',asyncHandler(async(req,res)=>{
 let p:jwt.JwtPayload;try{p=jwt.verify(z.string().max(5000).parse(req.query.ticket),env.JWT_SECRET,{algorithms:['HS256'],issuer:'KCS_NEXUS',audience:'KCS_PRIVATE_LEARNING_VIDEO'}) as jwt.JwtPayload}catch{throw new ApiError(403,'Video access expired. Reopen the player / Accès vidéo expiré. Rouvrez le lecteur')}
 const id=uuid.parse(req.params.id),workspace=z.enum(['admin','staff','teacher','student','parent']).parse(p.workspace);
 if(p.purpose!=='PRIVATE_LEARNING_VIDEO'||p.resourceId!==id||typeof p.sub!=='string'||typeof p.reference!=='string'||!['view','download'].includes(p.mode))throw new ApiError(403,'Video access denied');
 await assertAccountAccess(p.sub);const user=await prisma.user.findUnique({where:{id:p.sub},select:{passwordChangedAt:true}});
 if(!user||typeof p.issuedAtMs!=='number'||p.issuedAtMs>Date.now()+10000||user.passwordChangedAt&&user.passwordChangedAt.getTime()>p.issuedAtMs)throw new ApiError(403,'Reopen the video after signing in');
 const a=await remoteActor({user:{sub:p.reference,role:workspace}} as AuthenticatedRequest);if(a.id!==p.sub)throw new ApiError(403,'Video account mismatch');
 const resource=await prisma.remoteResource.findFirst({where:{id,mime:{in:['video/mp4','video/webm']}}});if(!resource)throw new ApiError(404,'Video unavailable');
 await lessonAccess(a,resource.lessonId);await sendStoredLearningVideo(res,resource,p.mode);
}));
export async function cleanLearningVideoParts(now=Date.now()){
 await directories();let removed=0;
 for(const item of await readdir(partsRoot,{withFileTypes:true})){
  if(!item.isFile()||!/^[a-f0-9-]{36}\.json$/i.test(item.name))continue;
  const id=item.name.slice(0,-5),m=await readFile(metaPath(id),'utf8').then(t=>metaSchema.parse(JSON.parse(t))).catch(()=>null);
  if(!m||m.updatedAt>=now-DAY)continue;
  await locked(id,async tx=>{
   const latest=await readFile(metaPath(id),'utf8').then(t=>metaSchema.parse(JSON.parse(t))).catch(()=>null);if(!latest||latest.updatedAt>=now-DAY)return;
   if(!await tx.remoteResource.findUnique({where:{id},select:{id:true}}))await unlink(finalPath(latest)).catch(()=>{});
   await unlink(partPath(id)).catch(()=>{});await unlink(metaPath(id)).catch(()=>{});removed++;
  });
 }
 return removed;
}
let cleanupStarted=false;
export function startLearningVideoCleanup(){if(cleanupStarted)return;cleanupStarted=true;const run=()=>void cleanLearningVideoParts().catch(()=>{});setTimeout(run,90000).unref();setInterval(run,3600000).unref()}
