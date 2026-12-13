import test from 'node:test'
import assert from 'node:assert/strict'
import {assetWorkspaceRole as role} from './assetWorkspace.js'
const teacher={role:'TEACHER',email:'teacher@kcs.invalid'}
for(const own of ['STUDENT','PARENT'])test(own+' stays in own workspace',()=>{
 const user={role:own,email:'review@kcs.invalid'}
 assert.equal(role(user,own.toLowerCase(),''),own.toLowerCase())
 for(const requested of ['teacher','admin','staff','superadmin','principal','senior','discipline',own==='STUDENT'?'parent':'student'])assert.equal(role(user,requested,'root@kcs.invalid'),null)
})
test('teacher cannot promote self',()=>{
 assert.equal(role(teacher,'teacher','root@kcs.invalid'),'teacher')
 for(const requested of ['admin','principal','superadmin','senior','discipline','parent','student'])assert.equal(role(teacher,requested,'root@kcs.invalid'),null)
})
test('current additional workspace grant is required',()=>{
 assert.equal(role({...teacher,permissions:['nexus:principal-workspace']},'principal',''),'admin')
 assert.equal(role({...teacher,permissions:['nexus:senior-teacher-workspace']},'senior',''),'staff')
 assert.equal(role({...teacher,permissions:['nexus:discipline-director-workspace']},'discipline',''),'staff')
 assert.equal(role({...teacher,permissions:[]},'senior',''),null)
})
test('root identity and media restrictions remain enforced',()=>{
 assert.equal(role({role:'ADMIN',email:'root@kcs.invalid'},'superadmin','root@kcs.invalid'),'admin')
 assert.equal(role({role:'ADMIN',email:'other@kcs.invalid'},'superadmin','root@kcs.invalid'),null)
 assert.equal(role({...teacher,permissions:['nexus:media-only']},'teacher',''),null)
})
