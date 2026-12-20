// Run after build with node --experimental-test-module-mocks --test tests/document-submissions.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

test('one notification per recipient, historical access, rejected uploads and rollback', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'nexus-docs-'))
  t.after(() => rm(directory, {recursive:true, force:true}))
  const course = {id:'subject', name:'History', code:'H1', grade:'Grade 9', syllabus:null,
    teacher:{userId:'teacher'}, enrollments:['alice','bob'].map(userId=>({student:{userId}}))}
  const notices = []
  let fail = false
  const prisma = {
    course: {findFirst:async()=>course, findUnique:async()=>course, findMany:async()=>[course]},
    enrollment: {findMany:async()=>course.enrollments},
    user: {findMany:async({where})=>where.id.in.map(id=>({id,role:'STUDENT'}))},
    $transaction: async run => {
      let changes
      const result = await run({
        $queryRawUnsafe:async()=>[course],
        course:{update:async({data})=>{changes=data;return {...course,...data}}},
        notification:{createMany:async({data})=>{ if(fail)throw Error('test rollback'); notices.push(...data) }},
        auditLog:{create:async()=>{}},
      })
      Object.assign(course,changes)
      return result
    }
  }
  const mock = (name,namedExports)=>t.mock.module(new URL('../dist/'+name+'.js',import.meta.url).href,{namedExports})
  mock('config/prisma',{prisma})
  mock('utils/databaseActor',{databaseActorId:async()=> 'teacher'})
  mock('utils/uploadStorage',{uploadPath:()=>directory})
  mock('middleware/auth',{
    authenticate:(req,_res,next)=>{const sub=req.get('actor');req.user={sub,role:sub==='teacher'?'teacher':'student'};next()},
    requireRoles:(role)=>(req,res,next)=>req.user.role===role?next():res.sendStatus(403),
  })
  const {syllabiRouter}=await import('../dist/routes/syllabi.routes.js')
  const app=express()
  app.use(syllabiRouter)
  app.use((err,_req,res,_next)=>res.status(err.statusCode||500).send(err.message))
  const server=app.listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const read=(actor,path='')=>fetch(base+'/'+path,{headers:{actor}})
  const send=async (target,files,expected,mode='SELECTED')=>{
    const body=new FormData()
    for(const [k,v] of Object.entries({academicYear:'2026-2027',title:'Study kit',audienceMode:mode,
      targetUserIds:JSON.stringify(target),sharedUserIds:'[]'}))body.append(k,v)
    if(mode==='COURSE')body.append('confirmWholeCourse','true')
    if(expected)body.append('expectedPublishedAt',expected)
    files.forEach(([name,text,type])=>body.append('file',new Blob([text],{type:type||'application/pdf'}),name))
    return fetch(base+'/subject',{method:'POST',headers:{actor:'teacher'},body})
  }
  const group=[['Récit.pdf','first'],['notes.doc','second','application/msword'],['Practice.pdf','third']]
  const posted=await send(['alice','alice'],group)
  assert.equal(posted.status,201)
  const first=(await posted.json()).data
  assert.equal(first.delivery.fileCount,3)
  assert.deepEqual(notices.map(n=>n.userId),['alice'])
  const list=(await (await read('alice')).json()).data
  assert.equal(list[0].fileName,'Récit.pdf')
  assert.equal(list[0].attachments.length,2)
  assert.doesNotMatch(JSON.stringify(list),/storedName|targetUserIds|sharedUserIds/)
  assert.deepEqual((await (await read('bob')).json()).data,[])
  const url='subject/download?version='+encodeURIComponent(first.publishedAt)+'&attachment='
  assert.equal((await read('bob',url+'1')).status,403)
  assert.equal(await (await read('alice',url+'1')).text(),'second')
  assert.equal(await (await read('alice','subject/download')).text(),'first')
  assert.equal((await read('alice',url+'7')).status,404)
  assert.equal((await read('alice',url+'-1')).status,400)
  assert.equal((await send([],group)).status,422)
  assert.equal((await send(['alice'],[group[0],['bad.txt','bad','text/plain']])).status,400)
  assert.equal((await send(['alice'],Array(11).fill(group[0]))).status,400)
  assert.equal((await send(['alice'],[['empty.pdf','']])).status,400)
  assert.equal((await send(['alice'],[['large.pdf',new Uint8Array(15*1024*1024+1)]])).status,400)
  assert.equal((await send(['alice'],Array(4).fill(['large.pdf',new Uint8Array(13*1024*1024)]))).status,400)
  fail=true
  assert.equal((await send(['alice'],group)).status,500)
  fail=false
  assert.equal((await readdir(directory)).length,3)
  const updated=await send(['alice'],[],first.publishedAt)
  assert.equal((await updated.json()).data.attachments.length,2)
  assert.equal((await send(['alice'],group,first.publishedAt)).status,409)
  assert.equal((await send(['bob'],[['new.pdf','new']])).status,201)
  assert.equal(await (await read('alice',url+'2')).text(),'third')
  assert.equal((await read('bob',url+'2')).status,403)
  assert.equal((await read('alice','subject/download')).status,403)
  assert.equal((await (await read('alice')).json()).data.length,2)
  assert.equal((await send([],group,undefined,'COURSE')).status,201)
  assert.equal(await (await read('bob','subject/download?attachment=2')).text(),'third')
  assert.deepEqual(notices.map(n=>n.userId),['alice','alice','bob','alice','bob'])
  assert.equal((await fetch(base+'/subject',{method:'DELETE',headers:{actor:'teacher'}})).status,200)
  assert.equal((await readdir(directory)).length,0)
})
