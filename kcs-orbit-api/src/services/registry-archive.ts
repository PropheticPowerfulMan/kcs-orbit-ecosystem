import {Prisma} from '@prisma/client';
import {prisma} from '../db';
import {accessPolicyId} from './ecosystem-access';
import {registryDeletionPolicyId,revokeDeletedRegistryAccess} from './registry-deletion';
type Kind='parent'|'student'|'teacher';
export const archiveStateId=(organizationId:string,kind:Kind,id:string)=>accessPolicyId(organizationId,'recoverable-archive:'+kind+':'+id);
const error=(status:number,message:string)=>Object.assign(new Error(message),{status});
const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
async function entity(tx:Prisma.TransactionClient,organizationId:string,kind:Kind,id:string){
 return kind==='parent'?tx.parent.findFirst({where:{id,organizationId}}):kind==='student'?tx.student.findFirst({where:{id,organizationId}}):tx.teacher.findFirst({where:{id,organizationId}});
}
export async function archiveRegistryIdentity(input:{organizationId:string;kind:Kind;id:string;reason:string;actor:string}){
 return prisma.$transaction(async tx=>{
  const {organizationId,kind,id,reason,actor}=input,stateId=archiveStateId(organizationId,kind,id);
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))',stateId);
  const current=await entity(tx,organizationId,kind,id);if(!current)throw error(404,'Official identity not found');
  const previous=await tx.auditLog.findUnique({where:{id:stateId}}),metadata=(previous?.metadata||{}) as Record<string,any>;
  if(metadata.archived===true)return {stateId,generation:metadata.generation,identity:metadata.identity,archived:true,alreadyArchived:true};
  const identity=await revokeDeletedRegistryAccess(tx,organizationId,kind,id,actor);
  const generation=Number(metadata.generation||0)+1;
  const next={schemaVersion:1,archived:true,generation,identity,reason,actor,archivedAt:new Date().toISOString(),statusBefore:kind==='student'?(current as {status:string|null}).status:null};
  // Retain the canonical identity, family links, external IDs and all academic/financial dependencies.
  if(kind==='student')await tx.student.update({where:{id},data:{status:'ARCHIVED'}});
  await tx.auditLog.upsert({where:{id:stateId},create:{id:stateId,organizationId,action:'REGISTRY_RECOVERABLE_ARCHIVE_STATE',entityType:kind,entityId:id,metadata:json(next)},update:{metadata:json(next)}});
  await tx.auditLog.create({data:{organizationId,action:'REGISTRY_ENTITY_ARCHIVED',entityType:kind,entityId:id,metadata:json({...next,stateId,relationshipsPreserved:true})}});
  return {stateId,generation,identity,archived:true,alreadyArchived:false};
 },{maxWait:10000,timeout:20000});
}
export async function restoreRegistryIdentity(input:{organizationId:string;kind:Kind;id:string;stateId:string;generation:number;reason:string;actor:string}){
 return prisma.$transaction(async tx=>{
  const {organizationId,kind,id,stateId,generation,reason,actor}=input;
  if(stateId!==archiveStateId(organizationId,kind,id))throw error(409,'Archive identity mismatch');
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))',stateId);
  const state=await tx.auditLog.findFirst({where:{id:stateId,organizationId,action:'REGISTRY_RECOVERABLE_ARCHIVE_STATE',entityId:id}}),metadata=(state?.metadata||{})as Record<string,any>;
  if(!state||metadata.generation!==generation)throw error(409,'This archive version is no longer current');
  if(metadata.archived===false)return {restored:true,alreadyRestored:true,identity:metadata.identity};
  if(metadata.archived!==true)throw error(409,'No recoverable archive is available');
  const current=await entity(tx,organizationId,kind,id);if(!current)throw error(409,'The retained official identity is unavailable');
  const policyId=registryDeletionPolicyId(organizationId,kind,id),policy=await tx.auditLog.findUnique({where:{id:policyId}});
  const policyMetadata=(policy?.metadata||{})as Record<string,any>;
  if(policyMetadata.registryDeletion!==true||policyMetadata.blocked!==true)throw error(409,'The archive access state changed; review it before restoring');
  if(kind==='student'){
   if((current as {status:string|null}).status!=='ARCHIVED')throw error(409,'Learner status changed after archival');
   await tx.student.update({where:{id},data:{status:metadata.statusBefore||'ACTIVE'}});
  }
  const restoredAt=new Date().toISOString();
  // Independent blocking policies are separate rows and remain untouched.
  await tx.auditLog.update({where:{id:policyId},data:{metadata:json({...policyMetadata,blocked:false,registryDeletion:false,restoredAt,actor})}});
  await tx.auditLog.update({where:{id:stateId},data:{metadata:json({...metadata,archived:false,restoredAt,restoreReason:reason,restoredBy:actor})}});
  await tx.auditLog.create({data:{organizationId,action:'REGISTRY_ENTITY_RESTORED',entityType:kind,entityId:id,metadata:json({stateId,generation,reason,actor,identity:metadata.identity})}});
  await tx.auditLog.create({data:{organizationId,action:'REGISTRY_DIRECT_EDIT',entityType:kind,entityId:id,metadata:{reason:'RESTORATION',stateId,generation}}});
  return {restored:true,alreadyRestored:false,identity:metadata.identity};
 },{maxWait:10000,timeout:20000});
}
