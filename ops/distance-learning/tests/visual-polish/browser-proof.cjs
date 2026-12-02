const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('/runtime/node_modules/playwright');
const base='https://photo-polish-qa.test',boundary='home-photo-polish-20261202';
function contrast(a,b){const lum=x=>{const c=x.match(/[\d.]+/g).slice(0,3).map(n=>{const s=+n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4});return .2126*c[0]+.7152*c[1]+.0722*c[2]};const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
(async()=>{
 const browser=await chromium.launch({args:['--ignore-certificate-errors']}),f=JSON.parse(fs.readFileSync('/qa/fixtures.private.json')),results=[];
 async function context(width,theme='light',language='en',actor,role='teacher',touch=false){
  const c=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width,height:950},hasTouch:touch});
  await c.route('**/*',r=>{const u=new URL(r.request().url());return !['https:','http:'].includes(u.protocol)||u.origin===base?r.continue():r.abort()});
  await c.addInitScript(({theme,language,actor,role})=>{localStorage.setItem('kcs-ui',JSON.stringify({state:{language,theme},version:0}));if(actor)sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user:{id:actor.id,role,email:'synthetic@example.invalid',firstName:'Synthetic',lastName:role,permissions:[],...(role==='admin'?{isSuperAdministrator:true}:{})},token:actor.token,refreshToken:'qa-refresh'},version:0}))},{theme,language,actor,role});
  return c
 }
 for(const [width,touch,language]of [[390,false,'en'],[768,true,'fr'],[820,true,'en'],[1024,true,'en'],[1366,true,'en'],[1440,false,'en']]){
  const c=await context(width,'light',language,undefined,undefined,touch);
  await c.route('**/api/site-content?*',async r=>{const u=new URL(r.request().url());if(u.searchParams.get('page')!=='home')return r.continue();return r.fulfill({json:{success:true,data:{fields:{'home.div:0.section:0.div:0.background.0':{kind:'background',original:'/images/kcs/assembly.jpg',value:'/test-poster.jpeg'}}}}})});
  await c.route('**/test-poster.jpeg',r=>r.fulfill({contentType:'image/jpeg',body:fs.readFileSync('/qa/poster.jpeg')}));
  const p=await c.newPage(),response=await p.goto(base+'/',{waitUntil:'networkidle'});assert.equal(response.headers()['x-staging-boundary'],boundary);
  await p.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.home-hero-media')).getPropertyValue('--public-photo-ratio'))>0);
  await p.waitForFunction(()=>[...document.querySelector('.home-hero-copy>.max-w-4xl').children].every(el=>Number(getComputedStyle(el).opacity)>.995));
  const data=await p.locator('[data-public-hero]').evaluate(el=>{const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right}};const m=el.querySelector('.home-hero-media'),copy=el.querySelector('.home-hero-copy>.max-w-4xl'),s=getComputedStyle(m);return{photo:rect(m),intro:rect(copy.querySelector(':scope>p')),actions:rect(copy.children[3]),statistics:rect(copy.querySelector('.mt-16')),position:s.position,copyZ:getComputedStyle(el.querySelector('.home-hero-copy')).zIndex,overlayZ:getComputedStyle(el.querySelector('.hero-overlay')).zIndex,size:s.backgroundSize,ratio:Number(s.getPropertyValue('--public-photo-ratio')),overflow:document.documentElement.scrollWidth>innerWidth+2}});
  assert.equal(data.size,'contain');assert.ok(Math.abs(data.ratio-2480/3508)<.002);assert.equal(data.overflow,false);
  if(width===1440)assert.ok(Math.abs(data.photo.width/data.photo.height-data.ratio)<.005,'Natural desktop photo ratio');
  if(width<1400){assert.equal(data.position,'absolute');assert.ok(data.photo.x<=data.intro.x&&data.photo.right>=data.intro.right,'Photo spans behind Welcome text');assert.ok(data.photo.y<=data.intro.y&&data.photo.bottom>=data.intro.bottom,'Photo is a background rather than a separate row');assert.ok(+data.copyZ>+data.overlayZ,'Welcome text stays above the readability veil')}
  else assert.ok(data.photo.x>data.intro.right,'Desktop photo remains beside text');
  await p.screenshot({path:`/qa/home-${width}.png`,fullPage:width===390});results.push({name:'Home complete poster and responsive background',width,touch,language,...data});
  if([390,768,1440].includes(width))for(const path of ['/about','/academics','/news','/gallery','/contact','/admissions']){
   await p.goto(base+path,{waitUntil:'networkidle'});
   const fits=await p.locator('.public-site-main img[class*="object-cover"]').evaluateAll(images=>images.map(el=>getComputedStyle(el).objectFit));assert.ok(fits.every(f=>f==='cover'),path+' photographs fill their original frames');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
   results.push({name:'Original framing restored',path,width,photos:fits.length});
  }
  await c.close();console.log('PUBLIC_PASS',width)
 }
 for(const width of [390,820,1440])for(const theme of ['light','dark'])for(const language of ['en','fr']){
  const role=width===820?'admin':'teacher',actor=role==='admin'?f.users.root:f.users.teacher,c=await context(width,theme,language,actor,role);
  let enabled=false;
  await c.route('**/api/learning/bootstrap',r=>r.fulfill({json:{success:true,data:{settings:{enabled,videoConfigured:true,videoStatus:{state:'READY'}},canCreate:true,canActivate:role==='admin',canMonitor:false,calendars:[{name:'2026-2027',isCurrent:true,periods:[]}],courses:[{id:f.courseId,name:'Synthetic course',grade:'Grade 12'}]}}}));
  await c.route('**/api/learning/lessons?*',r=>r.fulfill({json:{success:true,data:[]}}));await c.route('**/api/learning/lessons',r=>r.fulfill({json:{success:true,data:[]}}));
  const p=await c.newPage();const response=await p.goto(base+(role==='admin'?'/admin':'/portal/teacher')+'/distance-learning',{waitUntil:'networkidle'});assert.equal(response.headers()['x-staging-boundary'],boundary);
  const hero=p.locator('[data-distance-hero]');await hero.locator('button').nth(2).waitFor();
  for(const mode of ['standby','ready']){
   await p.waitForFunction(({mode,theme})=>getComputedStyle(document.querySelector('[data-distance-hero] .dl-start-now')).backgroundColor===(mode==='ready'?'rgb(240, 207, 144)':theme==='dark'?'rgb(52, 79, 96)':'rgb(215, 222, 223)'),{mode,theme});
   const data=await hero.evaluate(el=>{const rgb=e=>getComputedStyle(e).color;return{background:getComputedStyle(el).backgroundImage,title:rgb(el.querySelector('h2')),paragraphs:[...el.querySelectorAll('p')].map(rgb),buttons:[...el.querySelectorAll('button')].map(b=>{const s=getComputedStyle(b),r=b.getBoundingClientRect(),icon=b.querySelector('svg').getBoundingClientRect(),text=[...b.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()),range=document.createRange();range.selectNodeContents(text);const t=range.getBoundingClientRect();return{text:b.textContent,color:s.color,background:s.backgroundColor,border:s.borderWidth,borderStyle:s.borderStyle,opacity:s.opacity,disabled:b.disabled,height:r.height,iconGap:t.left-icon.right,within:icon.left>=r.left&&t.right<=r.right+1}}),overflow:document.documentElement.scrollWidth>innerWidth+2}});
   assert.equal(data.background,'linear-gradient(125deg, rgb(17, 61, 83), rgb(19, 89, 106))','The global card theme must not remove the hero background');
   assert.equal(data.overflow,false);assert.ok(contrast(data.title,'rgb(19,89,106)')>=4.5);assert.ok(data.paragraphs.every(x=>contrast(x,'rgb(19,89,106)')>=4.5));assert.equal(data.buttons.length,3);
   for(const button of data.buttons){assert.ok(parseFloat(button.border)>=1);assert.notEqual(button.background,'rgba(0, 0, 0, 0)');assert.ok(button.height>=44);assert.ok(button.iconGap>=6,'Icon space: '+button.text+' '+button.iconGap);assert.equal(button.within,true);assert.ok(contrast(button.color,button.background)>=4.5,'Button text contrast: '+JSON.stringify({width,theme,language,mode,...button}));assert.equal(button.opacity,'1')}
   assert.equal(data.buttons[1].disabled,mode==='standby');
   await p.screenshot({path:`/qa/distance-${width}-${theme}-${language}-${mode}.png`});results.push({name:'Distance hero: readable framed actions and separate icons',width,theme,language,role,mode,...data});
   if(mode==='standby'){enabled=true;await hero.locator('button').first().click();await p.waitForFunction(()=>!document.querySelector('[data-distance-hero] .dl-start-now').disabled)}
  }
  await hero.locator('button').nth(2).click();await p.getByRole('dialog').waitFor();await p.getByRole('dialog').getByRole('heading',{name:language==='fr'?'Planifier un cours à distance':'Schedule a remote class'}).waitFor();
  results.push({name:'Schedule action still opens its dialog',width,theme,language,role});await c.close();console.log('DISTANCE_PASS',width,theme,language)
 }
 await browser.close();fs.writeFileSync('/qa/browser-proof-results.json',JSON.stringify({status:'PASS',results},null,2));console.log(JSON.stringify({status:'PASS',checks:results.length}));
})().catch(e=>{console.error(e.stack);process.exit(1)});
