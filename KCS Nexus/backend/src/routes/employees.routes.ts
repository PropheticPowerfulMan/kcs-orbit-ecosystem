import {archiveEntity} from '../services/entityArchive.service.js'
import {databaseActorId} from '../utils/databaseActor.js'
import type {AuthenticatedRequest} from '../middleware/auth.js'
import { officialPhotoPreview } from '../services/officialPhotoPreview.js'
import { queueEmployeeChangeNotice } from '../services/employeeChangeDelivery.service.js'
import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config/env.js'
import { authenticate, requireSuperAdmin } from '../middleware/auth.js'
import { ApiError, asyncHandler, success } from '../utils/api.js'
export const employeesRouter=Router()
employeesRouter.use(authenticate,requireSuperAdmin())
const id=z.coerce.number().int().positive()
const call=async(path:string,init:RequestInit={})=>{if(!env.SAVANEX_API_URL||!env.SAVANEX_AUTH_API_KEY)throw new ApiError(503,'Savanex employee integration is not configured');const c=new AbortController(),t=setTimeout(()=>c.abort(),env.SAVANEX_TIMEOUT_SECONDS*1000);try{const response=await fetch(env.SAVANEX_API_URL.replace(/\/$/,'')+'/api/integration/'+path,{...init,signal:c.signal,headers:{'content-type':'application/json','x-api-key':env.SAVANEX_AUTH_API_KEY,...(init.headers||{})}}),body=await response.json().catch(()=>({}));if(!response.ok)throw new ApiError(response.status,body.detail||body.message||Object.entries(body).map(([field,value])=>field+': '+(Array.isArray(value)?value.join(', '):String(value))).join(' | ')||'Savanex employee operation failed' );return body}catch(error){if(error instanceof ApiError)throw error;throw new ApiError(502,'Savanex employee service is unavailable')}finally{clearTimeout(t)}}
const compactEmployee=async(employee:Record<string,unknown>)=>{const {photo_data,left_fingerprint_data,right_fingerprint_data,user,...rest}=employee;const official=photo_data||(user&&typeof user==='object'?(user as Record<string,unknown>).photo_data:null);const compactUser=user&&typeof user==='object'?Object.fromEntries(Object.entries(user as Record<string,unknown>).filter(([key])=>!['photo_data','avatar','left_fingerprint_data','right_fingerprint_data'].includes(key))):user;return {...rest,user:compactUser,photo_data:await officialPhotoPreview(typeof official==='string'?official:null),has_photo:Boolean(official)}}
employeesRouter.get('/',asyncHandler(async(_q,res)=>{const employees=await call('employees/');return success(res,Array.isArray(employees)?await Promise.all(employees.map(employee=>compactEmployee(employee as Record<string,unknown>))):employees)}))
employeesRouter.post('/',asyncHandler(async(q,res)=>success(res,await call('employees/',{method:'POST',body:JSON.stringify(q.body)}),'Employee created',201)))
employeesRouter.get('/:id',asyncHandler(async(q,res)=>success(res,await call('employees/'+id.parse(q.params.id)+'/'))))
employeesRouter.patch('/:id',asyncHandler(async(q,res)=>{const employee=await call('employees/'+id.parse(q.params.id)+'/',{method:'PATCH',body:JSON.stringify(q.body),headers:{'x-kcs-notification-owner':'NEXUS'}});const notificationDelivery=await queueEmployeeChangeNotice(employee).catch(()=>({queued:false,degraded:true}));return success(res,{...employee,notificationDelivery})}))
employeesRouter.delete('/:id',asyncHandler(async(q:AuthenticatedRequest,res)=>{
 const payload=z.object({confirmation:z.literal('ARCHIVER'),reason:z.string().trim().min(10).max(1000)}).parse(q.body)
 const actorId=await databaseActorId(q.user!.sub);if(!actorId)throw new ApiError(409,'The administrative audit identity is unavailable.')
 const employeeId=id.parse(q.params.id),employee=await call('employees/'+employeeId+'/')
 return success(res,await archiveEntity('employee',String(employeeId),payload.reason,actorId,employee),'Employee archived. Employment history and credentials are preserved.')
}))
