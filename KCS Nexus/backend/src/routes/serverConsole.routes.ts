import {lstat} from 'node:fs/promises'
import {Router} from 'express'
import {createConnection} from 'node:net'
import {z} from 'zod'
import {authenticate,requireSuperAdmin,requireRoles} from '../middleware/auth.js'
import {databaseActorId} from '../utils/databaseActor.js'
import {prisma} from '../config/prisma.js'
import {ApiError,asyncHandler,success} from '../utils/api.js'

// Only a bounded line protocol. No command, file name, URL or Docker connection is exposed.
const nonce=z.string().regex(/^[a-f0-9]{48}$/)
const approval=z.enum(['CONFIRM','CONFIRMER'])
const actionSchema=z.union([
 z.object({action:z.literal('clean'),confirmation:approval,nonce}).strict(),
 z.object({action:z.enum(['backup','mirror','drill','asset']),confirmation:approval}).strict(),
])
function request(line:string):Promise<Record<string,unknown>>{
 return new Promise((resolve,reject)=>{
  const socket=createConnection('/run/kcs-console/agent.sock')
  let reply=''
  const fail=()=>{socket.destroy();reject(new ApiError(503,'Supervision indisponible / Monitoring unavailable'))}
  socket.setTimeout(24000,fail)
  socket.once('connect',()=>socket.write(line+'\n'))
  socket.on('error',fail)
  socket.setEncoding('utf8')
  socket.on('data',chunk=>{reply+=chunk;if(reply.length>256000)fail()})
  socket.once('end',()=>{
   try{
    const result=JSON.parse(reply)
    if(result.ok!==true)return reject(new ApiError(409,'Action bloquée. Actualisez la supervision. / Action blocked. Refresh monitoring.'))
    resolve(result.data)
   }catch{fail()}
  })
 })
}
export const serverConsoleRouter=Router()
serverConsoleRouter.use(authenticate,requireSuperAdmin(),requireRoles('admin'),(_req,res,next)=>{
 res.set('Cache-Control','private, no-store');next()
})
serverConsoleRouter.get('/',asyncHandler(async(_req,res)=>{
 success(res,await request('status'))
}))
serverConsoleRouter.post('/preview',asyncHandler(async(req,res)=>{
 z.object({}).strict().parse(req.body)
 success(res,await request('preview'))
}))
serverConsoleRouter.post('/action',asyncHandler(async(req,res)=>{
 const input=actionSchema.parse(req.body)
 const actorId=await databaseActorId('configured-superadmin')
 const record=(action:string)=>prisma.auditLog.create({data:{actorId,action,targetType:'VpsConsole',targetId:input.action,metadata:{workspace:'superadmin'}}})
 await record('VPS_OPERATION_REQUESTED')
 try{
  const result=await request(input.action==='clean'?'clean:'+input.nonce:input.action)
  await record(input.action==='clean'?'VPS_CACHE_CHECKED':'VPS_JOB_REQUESTED')
  success(res,result)
 }catch(error){
  await record('VPS_OPERATION_UNCONFIRMED')
  throw error
 }
}))

// The browser chooses a separate passphrase. Never log or persist the submitted value.
serverConsoleRouter.post('/portable',asyncHandler(async(req,res)=>{
 const input=z.object({password:z.string().min(20).max(100).refine(s=>s.trim()===s&&!/[\r\n\x00]/.test(s)),confirmation:z.literal('EXPORT')}).strict().parse(req.body)
 const actorId=await databaseActorId('configured-superadmin')
 await prisma.auditLog.create({data:{actorId,action:'VPS_PORTABLE_EXPORT_REQUESTED',targetType:'VpsConsole',targetId:'portable'}})
 const reply=await request('portable:'+Buffer.from(input.password,'utf8').toString('base64'))
 success(res,reply)
}))

serverConsoleRouter.get('/portable/:digest',asyncHandler(async(req,res)=>{
 const digest=z.string().regex(/^[a-f0-9]{64}$/).parse(req.params.digest)
 const info=z.object({state:z.literal('ready'),sha256:z.literal(digest),size:z.number().positive(),at:z.number()})
 const result=info.safeParse((await request('status')).portable)
 if(!result.success)throw new ApiError(404,'Export indisponible / Export unavailable')
 const file='/run/kcs-console/copy.tar'
 const stat=await lstat(file)
 if(!stat.isFile()||stat.size!==result.data.size)throw new ApiError(409,'Export changed')
 const actorId=await databaseActorId('configured-superadmin')
 await prisma.auditLog.create({data:{actorId,action:'VPS_PORTABLE_DOWNLOAD_REQUESTED',targetType:'VpsConsole',targetId:'portable'}})
 res.set('X-Content-Type-Options','nosniff')
 res.download(file,'KCS-Restic-'+result.data.at+'.tar',{cacheControl:false,acceptRanges:false})
}))
