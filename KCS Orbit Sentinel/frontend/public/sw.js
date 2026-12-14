const VERSION='kcs-asset-sentinel-0.1.0-20261212',BASE='/assets/',PDF_CACHE='kcs-asset-pdf-engine-v1';
self.addEventListener('install',event=>event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll([BASE,BASE+'sentinel-mark.svg',BASE+'kcs-logo.jpg']))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>(key.startsWith('kcs-asset-sentinel-')&&key!==VERSION)||(key.startsWith('kcs-asset-pdf-')&&key!==PDF_CACHE)).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==location.origin||!url.pathname.startsWith(BASE)||url.pathname.startsWith(BASE+'api/')||url.searchParams.has('ticket')||/app-version|kcs-update|sw\.js|manifest/.test(url.pathname))return;
 const pdfEngine=[BASE+'vendor/pdf.js',BASE+'vendor/pdf.worker.js'].includes(url.pathname);
 if(pdfEngine){
  if(url.searchParams.get('v')!==PDF_CACHE.slice('kcs-asset-pdf-'.length))return;
  const cacheKey=url.origin+url.pathname+'?v='+url.searchParams.get('v');
  event.respondWith(caches.open(PDF_CACHE).then(async cache=>{const stored=await cache.match(cacheKey);if(stored)return stored;const response=await fetch(event.request);if(response.ok)event.waitUntil(cache.put(cacheKey,response.clone()));return response}));return;
 }
 if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).then(response=>{if(response.ok)event.waitUntil(caches.open(VERSION).then(cache=>cache.put(BASE,response.clone())));return response}).catch(()=>caches.match(BASE).then(response=>response||Response.error())));return}
 if(/\.(js|css|png|jpg|svg|woff2)$/.test(url.pathname))event.respondWith(caches.open(VERSION).then(async cache=>{const stored=await cache.match(event.request);if(stored)return stored;const response=await fetch(event.request);if(response.ok)event.waitUntil(cache.put(event.request,response.clone()));return response}));
});
