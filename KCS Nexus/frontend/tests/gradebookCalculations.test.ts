import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gradebookScorePercentage,gradebookWeightedAverage,zeroWeightScoredAssessments} from '../src/utils/gradebookCalculations.ts'
import type {Category,GradebookColumn} from '../src/utils/gradebookRecovery.ts'
const categories:Category[]=[{id:'test',name:'Test',weight:70},{id:'homework',name:'Homework',weight:30}]
const task=(id:string,category='test',term='Semester 1 · Quarter 2',maxPoints=10):GradebookColumn=>({id,title:id,type:category as GradebookColumn['type'],category,term,maxPoints,date:'2026-12-01'})
test('French decimal scores produce the same result as dot scores without changing stored values',()=>{
 for(const [value,expected] of [['8,5',85],['7,5',75],[',5',5],['8.5',85],[' 8,5 ',85]] as const)assert.equal(gradebookScorePercentage(value,10),expected)
 const scores={'t:s':'8,5'};assert.equal(gradebookWeightedAverage('s',[task('t')],categories,scores),85);assert.equal(scores['t:s'],'8,5')
})
test('invalid mixed separators cannot silently become numeric grades',()=>{
 for(const value of ['8,5.0','1,2,3','not a mark'])assert.equal(gradebookScorePercentage(value,10),null)
})
test('blank, exempt and incomplete marks are excluded; missing and unsubmitted marks count as zero',()=>{
 for(const value of ['',' ','E','i'])assert.equal(gradebookScorePercentage(value,10),null)
 for(const value of ['U','m','0'])assert.equal(gradebookScorePercentage(value,10),0)
 assert.equal(gradebookWeightedAverage('s',[task('t')],categories,{'t:s':'E'}),null)
})
test('changing a score and removing an assessment immediately change the calculated average',()=>{
 const tasks=[task('t1'),task('t2')];const scores={'t1:s':'5','t2:s':'9'}
 assert.equal(gradebookWeightedAverage('s',tasks,categories,scores),70)
 scores['t1:s']='7';assert.equal(gradebookWeightedAverage('s',tasks,categories,scores),80)
 assert.equal(gradebookWeightedAverage('s',[tasks[0]],categories,scores),70)
})
test('a zero-weight test is explicitly flagged and only affects the average after weights change',()=>{
 const tasks=[task('t'),task('h','homework')],scores={'t:s':'10','h:s':'5'}
 const zero=categories.map(c=>({...c,weight:c.id==='test'?0:100}))
 assert.equal(gradebookWeightedAverage('s',tasks,zero,scores),50)
 assert.deepEqual(zeroWeightScoredAssessments(tasks,zero,scores,['s']).map(t=>t.id),['t'])
 assert.equal(gradebookWeightedAverage('s',tasks,categories,scores),85)
 assert.deepEqual(zeroWeightScoredAssessments(tasks,categories,scores,['s']),[])
 assert.equal(gradebookWeightedAverage('s',[tasks[0]],zero,scores),null)
})
test('category weights are renormalized only across categories containing scored work',()=>{
 assert.equal(gradebookWeightedAverage('s',[task('t')],categories,{'t:s':'9'}),90)
})
test('learners and periods stay isolated; historical marks never enter a selected quarter',()=>{
 const q1=task('q1','test','Semester 1 · Quarter 1'),q2=task('q2')
 const scores={'q1:s':'10','q2:s':'6','q2:other':'9'}
 assert.equal(gradebookWeightedAverage('s',[q1,q2].filter(t=>t.term===q2.term),categories,scores),60)
 assert.equal(gradebookWeightedAverage('other',[q2],categories,scores),90)
})
