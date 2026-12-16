import test from 'node:test'
import assert from 'node:assert/strict'
import {certificateNarrative,certificateSignerName} from './certificateNarrative.js'

for(const language of ['fr','en'] as const){
 const title=language==='fr'?'Administrateur scolaire':'School Administrator'
 test('Institutional signature title appears once in '+language,()=>{
  for(const signatoryName of ['Admin Super','Super Admin','SUPER_ADMIN','superadmin','Administrateur scolaire','School Administrator']){
   assert.equal(certificateSignerName(signatoryName,language),title)
   for(const documentType of ['attendance','completion','admission'] as const){
    const {intro}=certificateNarrative({signatoryName,signatoryRole:'administrator',language,documentType,academicYear:'2026-2027',studentName:'Example',grade:'Grade 10'})
    assert.equal(intro.toLowerCase().split(title.toLowerCase()).length,2)
    assert.doesNotMatch(intro,/super/i)
   }
  }
  for(const person of ['Alex Super','Super Jean','Louise A.'])assert.equal(certificateSignerName(person,language),person)
 })
}
