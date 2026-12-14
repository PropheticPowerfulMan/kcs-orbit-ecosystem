
const{test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const file=path.resolve(__dirname,'../../../KCS Orbit Sentinel/frontend/public/sw.js'),source=fs.readFileSync(file,'utf8');
function harness(code=source,shared=new Map()){
 const handlers={},network=[],origin='https://school.test',base='/assets/';
 const caches={keys:async()=>[...shared.keys()],delete:async key=>shared.delete(key),open:async key=>{if(!shared.has(key))shared.set(key,new Map());const data=shared.get(key);return{addAll:async()=>{},match:async req=>data.get(typeof req==='string'?req:req.url)?.clone(),put:async(req,res)=>data.set(typeof req==='string'?req:req.url,res.clone()),keys:async()=>[...data.keys()].map(u=>new Request(u))}},match:async req=>{for(const d of shared.values()){const r=d.get(typeof req==='string'?req:req.url);if(r)return r.clone()}}};
 const self={addEventListener:(name,handler)=>handlers[name]=handler,clients:{claim:async()=>{}},skipWaiting:()=>{}};
 vm.runInNewContext(code,{self,caches,location:{origin},URL,Response,fetch:async req=>{network.push(req.url);return new Response('public engine',{status:200})}});
 return{shared,network,async activate(){const waits=[];handlers.activate({waitUntil:p=>waits.push(p)});await Promise.all(waits)},async get(url){const waits=[];let result;handlers.fetch({request:new Request(new URL(url,origin)),respondWith:p=>result=p,waitUntil:p=>waits.push(p)});const response=await result;await Promise.all(waits);return response},base};
}
test('manual API, release metadata, tickets and other apps bypass the worker',async()=>{
 const h=harness();for(const p of ['/assets/api/manuals/en','/assets/app-version.json','/assets/sw.js','/assets/kcs-update.js','/assets/manifest.webmanifest','/assets/vendor/pdf.js?ticket=x','/sentinel/assets/app.js','https://other.test/assets/vendor/pdf.js?v=engine-v1'])assert.equal(await h.get(p),undefined);assert.equal(h.network.length,0);assert.equal(h.shared.size,0);
});
test('engine cache survives UI updates and normalizes retry attempts',async()=>{
 const h=harness();await h.get('/assets/vendor/pdf.js?v=engine-v1&attempt=0');await h.get('/assets/vendor/pdf.js?v=engine-v1&attempt=1');await h.get('/assets/vendor/pdf.worker.js?v=engine-v1');assert.equal(h.network.length,2);
 const updated=harness(source.replace("kcs-asset-sentinel-0.1.0-20261212","kcs-asset-sentinel-new-ui"),h.shared);await updated.activate();await updated.get('/assets/vendor/pdf.js?v=engine-v1&attempt=9');assert.equal(updated.network.length,0);assert.equal(h.shared.get('kcs-asset-pdf-engine-v1').size,2);assert.ok([...h.shared.get('kcs-asset-pdf-engine-v1').keys()].every(k=>!k.includes('attempt')));
});
test('activation removes only obsolete own caches and preserves other PWA scopes',async()=>{
 const h=harness();for(const key of ['nexus-private-test','kcs-sentinel-current','kcs-asset-sentinel-old','kcs-asset-pdf-old','kcs-asset-pdf-engine-v1'])h.shared.set(key,new Map());await h.activate();assert.deepEqual([...h.shared.keys()].sort(),['kcs-asset-pdf-engine-v1','kcs-sentinel-current','nexus-private-test'].sort());assert.equal(await h.get('/assets/vendor/pdf.js?v=obsolete'),undefined);
});
