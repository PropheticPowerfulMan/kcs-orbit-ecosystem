const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('/runtime/node_modules/playwright');
const qa='https://eduplanner-entry-qa.test',school='https://kinshasachristianschool.org';
const jwt='qa.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.fixture';
(async()=>{const browser=await chromium.launch({args:['--ignore-certificate-errors']}),results=[];
for(const workspace of ['teacher','principal','senior','superadmin','expired']){
 const role=workspace==='principal'?'principal':workspace==='senior'?'vice-principal':workspace==='superadmin'?'administrator':'teacher';
 const profile={id:'synthetic-planner',name:'Synthetic KCS Educator',email:'synthetic@example.invalid',role,status:'active',department:'Teaching',subjects:[],grade_classes:[]};let sso=0,verified=[];
 const c=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1440,height:1000}});
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(!['http:','https:'].includes(u.protocol))return r.continue();
  if(u.origin===school){
   if(u.pathname==='/lesson-plan/api/auth/ecosystem-sso'){sso++;assert.equal(r.request().postDataJSON().ticket,'synthetic-'+workspace);return r.fulfill({status:workspace==='expired'?401:200,json:workspace==='expired'?{error:'Synthetic expired launch ticket'}:{access_token:jwt,refresh_token:'fixture-refresh',user:{id:profile.id,email:profile.email},institutional_workspace:workspace}})}
   if(u.pathname==='/lesson-plan/api/auth/session-profile'){const selected=r.request().postDataJSON().workspace;verified.push(selected);return r.fulfill({json:{profile,workspace:selected||'teacher'}})}
   if(u.pathname.startsWith('/lesson-plan/api/'))return r.fulfill({json:{success:true,data:[]}});
   return r.fulfill({response:await r.fetch({url:qa+u.pathname+u.search})});
  }
  if(u.hostname.endsWith('.supabase.co'))return r.fulfill({json:u.pathname.includes('/profiles')?[profile]:[]});
  return r.abort();
 });
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(school+'/lesson-plan/#/sso?ticket=synthetic-'+workspace,{waitUntil:'networkidle'});
 if(workspace==='expired'){await p.getByText('Secure access unavailable').waitFor();assert.match(await p.locator('body').innerText(),/Synthetic expired/)}
 else{await p.locator('.ep-greeting').waitFor();assert.match(await p.locator('body').innerText(),/Synthetic KCS Educator/);assert.ok(verified.every(v=>v===workspace),JSON.stringify(verified));const stored=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('powerful-lesson-planner:supabase-session:workspace')));assert.equal(stored.workspace,workspace);assert.match(await p.locator('body').innerText(),new RegExp(workspace==='senior'?'Senior Teacher':workspace==='superadmin'?'Administrator':workspace==='principal'?'Principal':'Teacher'));await p.screenshot({path:'/qa/eduplanner-'+workspace+'.png'})}
 assert.equal(sso,1,'One-use ticket consumed once');assert.deepEqual(errors,[]);results.push({workspace,ticketConsumedOnce:true,roleVerified:true});await c.close();console.log('SSO_PASS',workspace)
}
for(const baseline of [true,false]){
 const c=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin===school)return r.fulfill({response:await r.fetch({url:qa+(baseline&&u.pathname.startsWith('/lesson-plan/')?'/baseline':'')+u.pathname+u.search})});return r.abort()});const p=await c.newPage();await p.goto(school+'/lesson-plan/#/login',{waitUntil:'networkidle'});const hasDemo=await p.locator('select').count();if(baseline)assert.ok(hasDemo>0,'Baseline reproduces demo account options');else{assert.equal(hasDemo,0,'Production build has no demo account selector');assert.ok(await p.locator('input[type=password]').count()>0)}results.push({baseline,demoSelector:hasDemo>0});await c.close()
}
// Use the actual Nexus launcher, with all network calls confined to the private QA gateway.
const c=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1440,height:1000}}),user={id:'synthetic-teacher',role:'teacher',firstName:'Synthetic',lastName:'Educator',email:'synthetic@example.invalid',permissions:[]};let launchWorkspace;
await c.addInitScript(({user,jwt})=>{sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user,token:jwt,refreshToken:'fixture-refresh'},version:0}));localStorage.setItem('kcs-ui',JSON.stringify({state:{language:'en',theme:'dark'},version:0}))},{user,jwt});
await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==school)return r.abort();if(u.pathname==='/api/lesson-plan/launch'){launchWorkspace=r.request().headers()['x-nexus-academic-workspace'];return r.fulfill({json:{success:true,data:{url:school+'/lesson-plan/#/sso?ticket=synthetic-launch'}}})}if(u.pathname==='/api/auth/me')return r.fulfill({json:{success:true,data:user}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{success:true,data:[]}});if(u.pathname.startsWith('/lesson-plan/'))return r.fulfill({response:await r.fetch({url:qa+u.pathname+u.search})});return r.fulfill({response:await r.fetch({url:qa+u.pathname+u.search})})});
const p=await c.newPage();await p.goto(school+'/portal/teacher/settings',{waitUntil:'networkidle'});await p.locator('[data-eduplanner-launch]').first().click();await p.waitForTimeout(500);assert.equal(launchWorkspace,'teacher');results.push({actualNexusTeacherLauncher:true,selectedWorkspace:launchWorkspace});await c.close();
await browser.close();fs.writeFileSync('/qa/eduplanner-proof-results.json',JSON.stringify({status:'PASS',results},null,2));console.log('EDUPLANNER_PASS',results.length)
})().catch(e=>{console.error(e.stack);process.exit(1)});
