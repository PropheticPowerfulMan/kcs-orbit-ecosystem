import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
const database=new URL(process.env.DATABASE_URL)
assert.equal(database.hostname,'jury_db');assert.equal(database.pathname,'/learning_stage_20261127')
assert.equal(process.env.NEXUS_UPLOADS_DIR,'/qa/uploads')
const {default:jwt}=await import(process.cwd()+'/node_modules/jsonwebtoken/index.js')
const actor={token:jwt.sign({sub:'configured-superadmin',role:'admin'},process.env.JWT_SECRET,{expiresIn:'10m'})}
const base='http://127.0.0.1:5000/api',headers={Authorization:'Bearer '+actor.token}
async function call(path,method='GET',body){const r=await fetch(base+path,{method,headers:{...headers,...(body&&! (body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined});const data=await r.json();assert.ok(r.ok,method+' '+path+' '+r.status+' '+JSON.stringify(data));return data.data}
for(let n=0;n<100;n++){try{const r=await fetch('http://127.0.0.1:5000/health');if(r.ok)break}catch{}await new Promise(resolve=>setTimeout(resolve,200))}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK64AAAAASUVORK5CYII=','base64')
let media,post,event
try{
 await call('/media/uploads/access?kind=IMAGE&size='+png.length)
 const form=new FormData();form.set('file',new Blob([png],{type:'image/png'}),'news-cover-qa.png');form.set('title','Isolated QA cover');form.set('category','News & Events');form.set('tags','news,event,cover');form.set('type','IMAGE')
 media=await call('/media/uploads/file','POST',form);assert.match(media.url,/\/uploads\/media\//)
 const image=await fetch(new URL(media.url,'http://127.0.0.1:5000'));assert.equal(image.status,200);const received=Buffer.from(await image.arrayBuffer());assert.equal(createHash('sha256').update(received).digest('hex'),createHash('sha256').update(png).digest('hex'))
 post=await call('/news','POST',{title:'QA cover persistence',slug:'qa-cover-'+randomUUID(),excerpt:'Isolated demonstration article summary.',content:'Synthetic article created only to verify the uploaded cover image.',category:'NEWS',coverImage:null,tags:['qa']})
 await call('/news/'+post.id,'PUT',{coverImage:media.url})
 assert.ok((await call('/news/'+post.id)).coverImage.endsWith(media.url.split('/').at(-1)))
 event=await call('/events','POST',{title:'QA cover event',description:'Synthetic event for image validation only.',startDate:'2027-01-15T08:00:00Z',endDate:'2027-01-15T09:00:00Z',location:'QA environment',type:'ACADEMIC',audienceRoles:['ADMIN'],reminderEnabled:false,coverImage:null})
 await call('/events/'+event.id,'PUT',{coverImage:media.url})
 assert.ok((await call('/events/'+event.id)).coverImage.endsWith(media.url.split('/').at(-1)))
 await fs.writeFile('/qa/api-proof-results.json',JSON.stringify({status:'PASS',preflight:true,realUpload:true,exactImageBytes:true,articleCoverPersisted:true,eventCoverPersisted:true,productionUntouched:true},null,2))
 console.log('REAL_API_UPLOAD_AND_PERSISTENCE_PASS')
}finally{
 if(post)await call('/news/'+post.id,'DELETE')
 if(event)await call('/events/'+event.id,'DELETE')
 if(media)await call('/media/'+media.id,'DELETE')
}
