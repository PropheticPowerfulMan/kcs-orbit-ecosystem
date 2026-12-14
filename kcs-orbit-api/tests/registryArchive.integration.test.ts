import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
test('reversible registry archives preserve identities, relationships and independent blocks',{skip:process.env.RUN_ARCHIVE_DB_TESTS!=='1'},async()=>{
 const target=new URL(process.env.DATABASE_URL||'http://invalid')
 assert.equal(target.hostname,'entity-archives-db-qa');assert.equal(target.pathname,'/archive_orbit_qa')
 const {prisma}=await import('../src/db')
 const {archiveRegistryIdentity,restoreRegistryIdentity}=await import('../src/services/registry-archive')
 const {loadSharedDirectory}=await import('../src/services/shared-directory.service')
 const {registryIdentityWasDeleted,registryDeletionPolicyId}=await import('../src/services/registry-deletion')
 const prefix='qa-'+randomUUID(),org=await prisma.organization.create({data:{id:prefix,name:'Archive QA',slug:prefix}})
 try{
  const parent=await prisma.parent.create({data:{id:prefix+'-p',organizationId:org.id,fullName:'QA Parent',email:prefix+'-parent@example.invalid',accessCode:prefix+'-P',physicalAddress:'Preserved address',familyContacts:[{email:'qa-relative@example.invalid'}]}})
  const teacher=await prisma.teacher.create({data:{id:prefix+'-t',organizationId:org.id,fullName:'QA Teacher',accessCode:prefix+'-T'}})
  const schoolClass=await prisma.class.create({data:{id:prefix+'-class',name:'Grade 12',organizationId:org.id,teacherId:teacher.id}})
  const student=await prisma.student.create({data:{id:prefix+'-s',organizationId:org.id,firstName:'QA',lastName:'Learner',gender:'F',status:'ACTIVE',accessCode:prefix+'-S',parentId:parent.id,classId:schoolClass.id}})
  await prisma.externalLink.create({data:{organizationId:org.id,appSlug:'KCS_NEXUS',entityType:'parent',externalId:prefix+'-external-p',nexusEntityId:parent.id}})
  await prisma.grade.create({data:{studentId:student.id,organizationId:org.id,subject:'QA Math',score:85,maxScore:100,term:'Quarter 1'}})
  await prisma.payment.create({data:{studentId:student.id,organizationId:org.id,amount:100,motif:'QA tuition'}})
  const independent=await prisma.auditLog.create({data:{id:prefix+'-independent',organizationId:org.id,action:'ECOSYSTEM_ACCOUNT_ACCESS_POLICY',entityType:'IdentityAccess',entityId:student.id,metadata:{blocked:true,reason:'INDEPENDENT_DECISION',registryDeletion:false}}})
  const savedGrades=await prisma.grade.findMany({where:{studentId:student.id}}),savedPayments=await prisma.payment.findMany({where:{studentId:student.id}})
  for(const [kind,id]of [['parent',parent.id],['student',student.id],['teacher',teacher.id]] as const){
   const input={organizationId:org.id,kind,id,reason:'Reviewed duplicate record in QA only',actor:'KCS_NEXUS'}
   const archive=await archiveRegistryIdentity(input),again=await archiveRegistryIdentity(input)
   assert.equal(again.generation,archive.generation);assert.equal(again.alreadyArchived,true)
   assert.equal(await registryIdentityWasDeleted(prisma,org.id,kind,id),true)
   const directory=await loadSharedDirectory(org.id),collection=kind==='parent'?directory.parents:kind==='student'?directory.students:directory.teachers
   assert(!collection.some(row=>row.id===id));assert(directory.deletedEntities?.some(row=>row.id===id))
   if(kind==='parent')assert.equal(directory.students.find(row=>row.id===student.id)?.parentId,null)
   await assert.rejects(restoreRegistryIdentity({...input,stateId:archive.stateId,generation:archive.generation+1}),/no longer current/)
   await assert.rejects(restoreRegistryIdentity({...input,organizationId:'wrong-school',stateId:archive.stateId,generation:archive.generation}),/identity mismatch/)
   await restoreRegistryIdentity({...input,stateId:archive.stateId,generation:archive.generation})
   assert.equal(await registryIdentityWasDeleted(prisma,org.id,kind,id),false)
   assert.equal((await restoreRegistryIdentity({...input,stateId:archive.stateId,generation:archive.generation})).alreadyRestored,true)
   const second=await archiveRegistryIdentity(input);assert.equal(second.generation,archive.generation+1)
   await assert.rejects(restoreRegistryIdentity({...input,stateId:archive.stateId,generation:archive.generation}),/no longer current/)
   await restoreRegistryIdentity({...input,stateId:second.stateId,generation:second.generation})
  }
  const afterParent=await prisma.parent.findUniqueOrThrow({where:{id:parent.id}}),afterStudent=await prisma.student.findUniqueOrThrow({where:{id:student.id}}),afterClass=await prisma.class.findUniqueOrThrow({where:{id:schoolClass.id}})
  assert.equal(afterParent.accessCode,parent.accessCode);assert.deepEqual(afterParent.familyContacts,parent.familyContacts);assert.equal(afterParent.physicalAddress,parent.physicalAddress)
  assert.equal(afterStudent.parentId,parent.id);assert.equal(afterStudent.classId,schoolClass.id);assert.equal(afterStudent.status,'ACTIVE');assert.equal(afterStudent.accessCode,student.accessCode);assert.equal(afterClass.teacherId,teacher.id)
  assert.deepEqual(await prisma.grade.findMany({where:{studentId:student.id}}),savedGrades);assert.deepEqual(await prisma.payment.findMany({where:{studentId:student.id}}),savedPayments)
  assert.deepEqual(await prisma.auditLog.findUnique({where:{id:independent.id}}),independent)
  assert.equal(await prisma.externalLink.count({where:{organizationId:org.id,nexusEntityId:parent.id}}),1)
  const directory=await loadSharedDirectory(org.id);assert.deepEqual(directory.counts,{parents:1,students:1,teachers:1,families:1})
 }finally{await prisma.$disconnect()}
})
