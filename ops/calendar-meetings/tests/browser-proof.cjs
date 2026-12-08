const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('/runtime/node_modules/playwright');
const f=JSON.parse(fs.readFileSync('/qa/fixtures.private.json')),base='https://meetings-qa.test',results=[];
(async()=>{
 const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--ignore-certificate-errors','--autoplay-policy=no-user-gesture-required']});
 async function actor(key,role,width=1440,language='en',theme='light',path){
  const u=f.users[key],c=await browser.newContext({ignoreHTTPSErrors:true,permissions:['camera','microphone'],serviceWorkers:'block',viewport:{width,height:1000}});await c.route('**/*',r=>{const url=new URL(r.request().url());return !['http:','https:'].includes(url.protocol)||url.origin===base?r.continue():r.abort()});
  await c.addInitScript(({u,role,language,theme})=>{sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user:{id:u.id,role,firstName:'Synthetic',lastName:role,email:role+'@meetings.staging.invalid',permissions:u.permissions||[],accessRoles:[role],...(role==='admin'?{isSuperAdministrator:true}:{})},token:u.token,refreshToken:'qa-refresh'},version:0}));localStorage.setItem('kcs-ui',JSON.stringify({state:{language,theme},version:0}))},{u,role,language,theme});
  const p=await c.newPage();p.setDefaultTimeout(20000);const errors=[];p.on('pageerror',e=>errors.push(e.message));const response=await p.goto(base+(path||(role==='admin'?'/admin/distance-learning':'/portal/'+role+'/distance-learning')),{waitUntil:'networkidle'});assert.equal(response.headers()['x-staging-boundary'],'calendar-meetings-20261208');return{c,p,u,errors};
 }
 for(const [key,role]of [['teacher','teacher'],['parent','parent'],['learner','student'],['root','admin'],['staff','staff']])for(const width of [390,820,1440])for(const language of ['en','fr']){
  const a=await actor(key,role,width,language,language==='en'?'light':'dark'),p=a.p,fr=language==='fr';global.last=p;
  await p.locator('.dl-mode-tabs').getByRole('button',{name:fr?'Réunions et conversations':'Meetings and conversations',exact:true}).click();
  await p.locator('[data-meetings-workspace]').waitFor();await p.getByRole('button',{name:fr?'Planifier une réunion':'Schedule meeting',exact:true}).click();
  const dialog=p.getByRole('dialog',{name:fr?'Préparer une réunion privée':'Prepare a private meeting',exact:true});await dialog.waitFor();
  await dialog.getByLabel(fr?'Objet de la réunion':'Meeting title',{exact:true}).fill('Synthetic professional meeting');
  await dialog.getByLabel(fr?'Nom précis':'Precise name',{exact:true}).fill('Synthetic');
  await dialog.getByLabel(fr?'Rôle des invités':'Invitee role',{exact:true}).selectOption(role==='staff'?'TEACHER':'STUDENT');await dialog.getByLabel(fr?'Classe des invités':'Invitee class',{exact:true}).selectOption(role==='staff'?'':'Grade 9');
  await dialog.locator('.km-directory input[type=checkbox]:not([disabled])').first().waitFor();await dialog.locator('.km-directory input[type=checkbox]:not([disabled])').first().check();
  assert.ok(await dialog.locator('.km-selected button').count()>0);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
  const box=await dialog.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);assert.ok(Math.abs(box.x+box.width/2-width/2)<3);
  const b=await dialog.locator('.km-dialog-body').evaluate(e=>({s:e.scrollHeight,c:e.clientHeight,o:getComputedStyle(e).overflowY}));assert.ok(['auto','scroll'].includes(b.o));assert.ok(b.c>0);
  if(key==='teacher'&&language==='en'||key==='parent'&&width===390&&language==='fr')await dialog.screenshot({path:'/qa/meetings-'+key+'-'+width+'-'+language+'.png'});
  await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.notEqual(await p.evaluate(()=>document.body.style.overflow),'hidden');assert.deepEqual(a.errors,[]);
  results.push({name:'meeting composer and targeting',role,width,language,theme:language==='en'?'light':'dark'});console.log('UI_PASS',role,width,language);await a.c.close();
 }
 // The actual calendar component, prompt and server persistence.
 const root=await actor('root','admin',1440,'en','dark','/admin/academic-calendar');global.last=root.p;
 const panel=root.p.locator('[data-period-reopenings]');await panel.locator('summary').click();
 await panel.getByPlaceholder('Search by name or employee number').fill('teacher Synthetic');
 await panel.locator('label').filter({hasText:'teacher Synthetic · QA-teacher'}).getByRole('checkbox').check();
 await panel.getByRole('button',{name:'Allow corrections and submissions',exact:true}).click();
 let prompt=root.p.locator('[data-portal-action-dialog]');await prompt.waitFor();await prompt.locator('input').fill('Browser correction validation');await prompt.getByRole('button',{name:'Continue',exact:true}).click();
 await prompt.getByText('Allow corrections and new submissions?',{exact:false}).waitFor();await prompt.getByRole('button',{name:'Confirm',exact:true}).click();
 await panel.getByRole('status').filter({hasText:'Permission saved.'}).waitFor();await root.p.reload({waitUntil:'networkidle'});await panel.locator('summary').click();
 const row=panel.locator('article').filter({hasText:'teacher Synthetic'}).first();await row.getByRole('button',{name:'Revoke',exact:true}).click();
 prompt=root.p.locator('[data-portal-action-dialog]');await prompt.locator('input').fill('Browser revocation validation');await prompt.getByRole('button',{name:'Continue',exact:true}).click();await prompt.getByText('Revoke this permission?',{exact:false}).waitFor();await prompt.getByRole('button',{name:'Confirm',exact:true}).click();
 await panel.getByRole('status').filter({hasText:'Revocation saved.'}).waitFor();await root.p.reload({waitUntil:'networkidle'});await panel.locator('summary').click();await panel.locator('article').filter({hasText:'teacher Synthetic'}).first().getByRole('button',{name:'Allow again',exact:true}).waitFor();
 assert.deepEqual(root.errors,[]);results.push({name:'calendar prompt, grant, reload, revoke and persisted dashboard status'});await root.c.close();
 // Two real browser peers through the private KCS SFU and the production-equivalent media gate.
 const teacher=await actor('teacher','teacher'),parent=await actor('parent','parent',390);global.last=teacher.p;
 for(const a of [teacher,parent])await a.p.locator('.dl-mode-tabs').getByRole('button',{name:'Meetings and conversations',exact:true}).click();
 await teacher.p.getByRole('button',{name:'Meet now',exact:true}).click();
 const d=teacher.p.getByRole('dialog',{name:'Prepare a private meeting',exact:true});await d.getByLabel('Meeting title',{exact:true}).fill('Live parent teacher proof');await d.getByLabel('Precise name',{exact:true}).fill('parent');await d.getByLabel('Invitee role',{exact:true}).selectOption('PARENT');
 await d.locator('.km-directory label').filter({has:teacher.p.getByText('parent Synthetic',{exact:true})}).getByRole('checkbox').check();
 const created=teacher.p.waitForResponse(r=>r.url().endsWith('/api/learning/meetings')&&r.request().method()==='POST');await d.getByRole('button',{name:'Save and open room',exact:true}).click();const cr=await created;assert.equal(cr.status(),201);const mid=(await cr.json()).data.id;
 await teacher.p.locator('[data-kcs-classroom]').getByText('Connected to KCS server',{exact:true}).waitFor({timeout:45000});
 await parent.p.getByRole('button',{name:'Refresh',exact:true}).click();const card=parent.p.locator('[data-meeting-id="'+mid+'"]');await card.getByRole('button',{name:'Join meeting',exact:true}).click();
 await parent.p.locator('[data-kcs-classroom]').getByText('Connected to KCS server',{exact:true}).waitFor({timeout:45000});
 for(const a of [teacher,parent]){await a.p.locator('[data-live-control="camera"]').click();await a.p.locator('[data-live-control="microphone"]').click()}
 for(const a of [teacher,parent])await a.p.waitForFunction(()=>[...document.querySelectorAll('[data-kcs-classroom] video')].filter(v=>v.readyState>=2&&v.videoWidth>0).length>=2,{timeout:45000});
 await teacher.p.locator('.dl-chat-compose textarea').fill('<b>Real private meeting chat</b>');await teacher.p.locator('.dl-chat-compose button[type=submit]').click();
 await parent.p.locator('.dl-chat-bubble').getByText('<b>Real private meeting chat</b>',{exact:true}).waitFor({timeout:15000});
 await parent.p.locator('[data-kcs-classroom]').screenshot({path:'/qa/real-meeting-parent-mobile.png'});
 await teacher.p.locator('[data-kcs-classroom]').getByRole('button',{name:'End for everyone',exact:true}).click();await teacher.p.locator('[data-portal-action-dialog]').getByRole('button',{name:'Confirm',exact:true}).click();
 await teacher.p.locator('[data-kcs-classroom]').waitFor({state:'hidden'});assert.deepEqual(teacher.errors,[]);assert.deepEqual(parent.errors,[]);
 results.push({name:'real teacher-parent videoconference, two video peers, reliable chat and confirmed room end'});await teacher.c.close();await parent.c.close();
 await browser.close();fs.writeFileSync('/qa/browser-results.json',JSON.stringify({status:'PASS',results},null,2));console.log('BROWSER_PASS',results.length);
})().catch(async e=>{console.error(e.stack);if(global.last){console.error((await global.last.locator('body').innerText()).slice(-4000));await global.last.screenshot({path:'/qa/browser-failure.png',fullPage:true}).catch(()=>{})}process.exit(1)});
