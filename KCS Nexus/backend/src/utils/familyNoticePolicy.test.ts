import test from 'node:test'
import assert from 'node:assert/strict'
import { studentRecordMail,pausedRecordEmail,notifyFamilyOfRecordChange, allowShiningMail, notifyShiningFamilies } from './familyNoticePolicy.js'

test('Shining Student informs learners but skips parents, including a shared mailbox', () => {
  assert.equal(notifyShiningFamilies(), false)
  assert.equal(allowShiningMail('PARENT', false), false)
  assert.equal(allowShiningMail('LEARNER', true), false)
  assert.equal(allowShiningMail('LEARNER', false), true)
})
test('password reset and unchanged records never produce a parent record-change notice', () => {
  const before = {grade:'Grade 8', firstName:'Alex', status:'ACTIVE', dateOfBirth:'2013-06-01T00:00:00Z'}
  for (const patch of [{}, {temporaryPassword: 'test'}, {failedLoginAttempts:0}, {accessCode:'new'},
    {status:'active', grade:'Grade 8', firstName:'Alex ', dateOfBirth:'2013-06-01', passwordChangedAt:new Date()}]) {
    assert.equal(notifyFamilyOfRecordChange(before,patch),false)
  }
  assert.equal(notifyFamilyOfRecordChange(before,{grade:'Grade 9', accessCode:'new'}),true)
  assert.equal(notifyFamilyOfRecordChange(before,{firstName:'Amal'}),true)
})
test('the school can re-enable Shining notifications independently', () => {
  process.env.KCS_SHINING_PARENT_NOTICES = 'true'
  try {
    assert.equal(allowShiningMail('PARENT', false),true)
    assert.equal(notifyFamilyOfRecordChange({},{mustChangePassword:true}),false)
  } finally { delete process.env.KCS_SHINING_PARENT_NOTICES }
})

test('record e-mail excludes family contacts without affecting creation, deletion or certificates',()=>{
  const parent='family@example.invalid',student='learner@example.invalid'
  assert.deepEqual(studentRecordMail('updated',student,[parent]),[student])
  assert.deepEqual(studentRecordMail('updated',' FAMILY@example.invalid ',[parent]),[])
  assert.deepEqual(studentRecordMail('updated',null,[parent]),[])
  assert.deepEqual(studentRecordMail('deleted',student,[parent]),[student,parent])
  assert.equal(pausedRecordEmail({kind:'ENTITY_CHANGE',entityType:'student',action:'updated'}),true)
  assert.equal(pausedRecordEmail({kind:'STUDENT_CHANGE',action:'updated'}),true)
  assert.equal(pausedRecordEmail({kind:'STUDENT_CHANGE',action:'updated',recordAudience:'learner'}),false)
  assert.equal(pausedRecordEmail({kind:'ENTITY_CHANGE',entityType:'teacher',action:'updated'}),false)
  assert.equal(pausedRecordEmail({kind:'CERTIFICATE',action:'updated'}),false)
})
