import type {Prisma} from '@prisma/client';
import {accessHash,accessPolicyId} from './ecosystem-access';
export type DeletedRegistryIdentity={id:string;entityType:'student'|'parent'|'teacher';externalIds:Array<{appSlug:string;externalId:string}>};
export const registryDeletionPolicyId=(organizationId:string,type:string,id:string)=>accessPolicyId(organizationId,'registry-deletion:'+type+':'+id);
export function registryDeletionMetadata(identity:DeletedRegistryIdentity,identifiers:unknown[],actor:string){return {blocked:true,registryDeletion:true,entityId:identity.id,entityType:identity.entityType,externalIds:identity.externalIds,identifierHashes:[...new Set([identity.id,...identifiers,...identity.externalIds.map(link=>link.externalId)].filter(Boolean).map(accessHash))],reason:'REGISTRY_IDENTITY_REMOVED',actor,updatedAt:new Date().toISOString()}}
export async function revokeDeletedRegistryAccess(tx:Prisma.TransactionClient,organizationId:string,type:DeletedRegistryIdentity['entityType'],id:string,actor:string){
 const entity=type==='student'?await tx.student.findUnique({where:{id},select:{id:true,email:true,accessCode:true,studentNumber:true}}):type==='parent'?await tx.parent.findUnique({where:{id},select:{id:true,email:true,accessCode:true}}):await tx.teacher.findUnique({where:{id},select:{id:true,email:true,accessCode:true,employeeId:true}});
 if(!entity)throw new Error('Registry identity disappeared before deletion');
 const externalIds=await tx.externalLink.findMany({where:{organizationId,nexusEntityId:id,entityType:type==='parent'?{in:['parent','family']}:type},select:{appSlug:true,externalId:true}});
 const email=entity.email?.trim();let uniqueEmail=email;
 if(email){const [students,parents,teachers]=await Promise.all([tx.student.count({where:{organizationId,email:{equals:email,mode:'insensitive'},...(type==='student'?{id:{not:id}}:{})}}),tx.parent.count({where:{organizationId,email:{equals:email,mode:'insensitive'},...(type==='parent'?{id:{not:id}}:{})}}),tx.teacher.count({where:{organizationId,email:{equals:email,mode:'insensitive'},...(type==='teacher'?{id:{not:id}}:{})}})]);if(students+parents+teachers)uniqueEmail=undefined}
 const identity:DeletedRegistryIdentity={id,entityType:type,externalIds};const row=entity as typeof entity&{studentNumber?:string;employeeId?:string};const metadata=registryDeletionMetadata(identity,[uniqueEmail,row.accessCode,row.studentNumber,row.employeeId],actor),policyId=registryDeletionPolicyId(organizationId,type,id);
 await tx.auditLog.upsert({where:{id:policyId},create:{id:policyId,organizationId,action:'ECOSYSTEM_ACCOUNT_ACCESS_POLICY',entityType:'IdentityAccess',entityId:id,metadata},update:{metadata}});
 await tx.auditLog.create({data:{organizationId,action:'REGISTRY_IDENTITY_ACCESS_REVOKED',entityType:type,entityId:id,metadata:{registryDeletion:true,actor}}});
 return identity;
}
export async function registryIdentityWasDeleted(db:Pick<Prisma.TransactionClient,'auditLog'>,organizationId:string,type:string,id:string){const row=await db.auditLog.findUnique({where:{id:registryDeletionPolicyId(organizationId,type,id)},select:{metadata:true}});return (row?.metadata as {registryDeletion?:boolean;blocked?:boolean}|null)?.registryDeletion===true&&(row?.metadata as {blocked?:boolean}|null)?.blocked===true}

export async function deletedRegistryIdentifiers(db:Pick<Prisma.TransactionClient,'auditLog'>,organizationId:string,identifiers:unknown[]){const hashes=new Set(identifiers.filter(Boolean).map(accessHash));if(!hashes.size)return false;const rows=await db.auditLog.findMany({where:{organizationId,action:'ECOSYSTEM_ACCOUNT_ACCESS_POLICY'},select:{metadata:true}});return rows.some(row=>{const m=row.metadata as {registryDeletion?:boolean;blocked?:boolean;identifierHashes?:string[]}|null;return m?.registryDeletion===true&&m.blocked===true&&m.identifierHashes?.some(hash=>hashes.has(hash))})}

export async function staleSourceRegistryReplay(db:Pick<Prisma.TransactionClient,'auditLog'|'externalLink'>,organizationId:string,entityType:string,externalId:string,occurredAt:string,appSlug:any){const date=new Date(occurredAt);if(!Number.isFinite(date.getTime()))return false;const link=await db.externalLink.findFirst({where:{organizationId,entityType,externalId,appSlug},select:{nexusEntityId:true}});if(!link)return false;return Boolean(await db.auditLog.findFirst({where:{organizationId,entityType,entityId:link.nexusEntityId,action:'REGISTRY_DIRECT_EDIT',createdAt:{gt:date}},select:{id:true}}))}

/** Reversible archive tombstones hide current directory entries without removing history. */
export async function deletedRegistryIdentityIds(db:Pick<Prisma.TransactionClient,'auditLog'>,organizationId:string|undefined,type:'parent'|'student'|'teacher'){
 const rows=await db.auditLog.findMany({where:{...(organizationId?{organizationId}:{}),action:'ECOSYSTEM_ACCOUNT_ACCESS_POLICY'},select:{metadata:true}});
 return rows.flatMap(row=>{const m=row.metadata as {registryDeletion?:boolean;blocked?:boolean;entityType?:string;entityId?:string}|null;return m?.registryDeletion===true&&m.blocked===true&&m.entityType===type&&typeof m.entityId==='string'?[m.entityId]:[]});
}
