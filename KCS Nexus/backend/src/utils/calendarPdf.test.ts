import test from 'node:test'
import assert from 'node:assert/strict'
import {calendarPlan,renderCalendar,publishedYear} from './calendarPdf.js'
const cal={name:'2026-2027',startDate:'2026-09-07T00:00:00Z',endDate:'2027-06-11T23:59:59Z',
 periods:[{type:'SEMESTER',sequence:1,startDate:'2026-09-07',endDate:'2027-01-29'},
 {type:'SEMESTER',sequence:2,startDate:'2027-02-01',endDate:'2027-06-11'}]}
const ranges=[{startDate:'2026-12-21',endDate:'2027-01-04',label:'Christmas Break'},
 {startDate:'2027-01-01',endDate:'2027-01-01',label:'New Year'}]
test('official dates, breaks and holiday precedence across years',()=>{
 const p=calendarPlan(cal,ranges,'fr')
 assert.equal(p.months.length,10)
 assert.equal(p.kind('2026-09-06'),'outside')
 assert.equal(p.kind('2026-09-07'),'first')
 assert.equal(p.kind('2026-12-21'),'break')
 assert.equal(p.kind('2026-12-25'),'holiday')
 assert.equal(p.kind('2027-02-01'),'second')
 assert.equal(p.events.filter(x=>x.startDate==='2027-01-01').length,1)
})
test('both PDF versions include an overview and a paginated register',async()=>{
 for(const lang of ['en','fr'] as const){
   const data=await renderCalendar(cal,ranges,lang)
   assert.equal(data.toString('ascii',0,5),'%PDF-')
   assert.equal(data.toString('latin1').match(/\/Type \/Page\b/g)?.length,2)
 }
})

test('the current download follows publication, while a dated link stays with its year',()=>{
 const next={name:'2027-2028',startDate:'2027-09-01',endDate:'2028-06-15',status:'PLANNED',isCurrent:false}
 const now={...cal,status:'ACTIVE',isCurrent:true}
 assert.equal(publishedYear([next,now])?.name,cal.name)
 assert.equal(publishedYear([next,now],next.name),undefined)
 const updated=[{...now,status:'CLOSED',isCurrent:false},{...next,status:'ACTIVE',isCurrent:true}]
 assert.equal(publishedYear(updated)?.name,next.name)
 assert.equal(publishedYear(updated,cal.name)?.name,cal.name)
 const revised={...updated[1],startDate:'2027-09-13'}
 assert.equal(calendarPlan(revised,[],'fr').kind('2027-09-10'),'outside')
 assert.equal(calendarPlan(revised,[{startDate:'2027-09-13',endDate:'2027-09-13',label:'Break'}],'en').kind('2027-09-13'),'break')
})
