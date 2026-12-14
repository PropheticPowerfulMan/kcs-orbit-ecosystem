import {Router} from 'express'
import {z} from 'zod'
import {authenticate,requireSuperAdmin,type AuthenticatedRequest} from '../middleware/auth.js'
import {databaseActorId} from '../utils/databaseActor.js'
import {ApiError,asyncHandler,success} from '../utils/api.js'
import {archiveEntity,entityArchives,resumeEntityArchive,restoreEntityArchive} from '../services/entityArchive.service.js'
export const entityArchivesRouter=Router()
entityArchivesRouter.use(authenticate,requireSuperAdmin())
const body=z.object({confirmation:z.literal('RESTAURER'),reason:z.string().trim().min(10).max(1000)})
async function actor(req:AuthenticatedRequest){const id=await databaseActorId(req.user!.sub);if(!id)throw new ApiError(409,'The administrative audit identity is unavailable.');return id}
entityArchivesRouter.get('/',asyncHandler(async(_req,res)=>success(res,await entityArchives())))
entityArchivesRouter.post('/',asyncHandler(async(req:AuthenticatedRequest,res)=>{
 const payload=z.object({kind:z.enum(['parent','student','employee']),identifier:z.string().trim().min(1).max(200),confirmation:z.literal('ARCHIVER'),reason:z.string().trim().min(10).max(1000)}).parse(req.body)
 return success(res,await archiveEntity(payload.kind,payload.identifier,payload.reason,await actor(req)),'Record archived. It can be restored from Archives.')
}))

entityArchivesRouter.post('/:id/resume',asyncHandler(async(req:AuthenticatedRequest,res)=>{
 z.object({confirmation:z.literal('ARCHIVER')}).parse(req.body)
 return success(res,await resumeEntityArchive(String(req.params.id),await actor(req)),'Archival confirmed. Records remain recoverable.')
}))
entityArchivesRouter.post('/:id/restore',asyncHandler(async(req:AuthenticatedRequest,res)=>{
 const payload=body.parse(req.body)
 return success(res,await restoreEntityArchive(String(req.params.id),payload.reason,await actor(req)),'The record has been restored. Independent access restrictions are preserved.')
}))
