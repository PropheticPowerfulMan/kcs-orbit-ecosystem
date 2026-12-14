import test from 'node:test'
import assert from 'node:assert/strict'
import {assetWorkspaceRole as role,isAssetSuperAdministrator} from './assetWorkspace.js'
const root='root@kcs.invalid'
for(const own of ['STUDENT','PARENT','TEACHER','STAFF','ADMIN'])test(own+' cannot inherit Assets access',()=>{
 const user={role:own,email:'other@kcs.invalid',permissions:['nexus:principal-workspace','nexus:senior-teacher-workspace','nexus:discipline-director-workspace'],teacherProfile:{}}
 for(const workspace of ['student','parent','teacher','staff','admin','superadmin','principal','senior','discipline'])assert.equal(role(user,workspace,root),null)
})
test('only the configured canonical administrator keeps access in any selected Nexus workspace',()=>{
 const user={role:'ADMIN',email:root}
 assert.equal(isAssetSuperAdministrator(user,root),true)
 for(const workspace of ['teacher','admin','superadmin','principal','senior','discipline'])assert.equal(role(user,workspace,root),'admin')
 assert.equal(role({...user,role:'TEACHER'},'superadmin',root),null)
 assert.equal(role({...user,permissions:['nexus:media-only']},'superadmin',root),null)
 assert.equal(role(user,'superadmin',''),null)
})
