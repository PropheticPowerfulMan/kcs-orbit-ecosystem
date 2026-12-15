
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('fs'),assert=require('node:assert/strict');
const origin=process.env.NEXUS_TEST_URL||'http://localhost:8097';
const artifactDir=process.env.NEXUS_TEST_ARTIFACTS||'test-results/principal-navigation';
fs.mkdirSync(artifactDir,{recursive:true});
const directory={
 source:'orbit',visibility:'shared-directory',organizationId:'qa-school',
 counts:{students:2,parents:2,teachers:1,families:2},deletedEntities:[],
 students:[
 {id:'qa-s1',fullName:'QA Learner Alpha',firstName:'Alpha',lastName:'QA Learner',studentNumber:'QA-S001',className:'Grade 7',classId:'qa-g7',parentId:'qa-p1',status:'ACTIVE',email:'alpha@example.invalid',externalIds:[],photoData:null},
 {id:'qa-s2',fullName:'QA Learner Beta',firstName:'Beta',lastName:'QA Learner',studentNumber:'QA-S002',className:'Grade 12',classId:'qa-g12',parentId:'qa-p2',status:'ACTIVE',email:'beta@example.invalid',externalIds:[],photoData:null}],
 parents:[
 {id:'qa-p1',displayId:'QA-P001',fullName:'QA Family Alpha',firstName:'Alpha',lastName:'QA Family',email:'family-alpha@example.invalid',studentIds:['qa-s1'],externalIds:[],additionalEmails:[],familyContacts:[],photoData:null},
 {id:'qa-p2',displayId:'QA-P002',fullName:'QA Family Beta',firstName:'Beta',lastName:'QA Family',email:'family-beta@example.invalid',studentIds:['qa-s2'],externalIds:[],additionalEmails:[],familyContacts:[],photoData:null}],
 teachers:[{id:'qa-t1',fullName:'QA Teacher',employeeId:'QA-T001',externalIds:[],photoData:null}]
};
const overview={stats:{},attendanceByClass:[],applications:[],reportCards:[],announcements:[],recentActivity:[]};
async function context(browser,{mode,lang,width,theme}){
 const user={id:mode==='super'?'configured-superadmin':'qa-principal',role:mode==='staff'?'staff':mode==='super'?'admin':'teacher',firstName:'QA',lastName:mode==='super'?'SuperAdmin':'Principal',email:'qa-'+mode+'@example.invalid',permissions:mode==='super'?[]:mode==='staff'?['nexus:staff-workspace']:['nexus:principal-workspace','nexus:staff-workspace'],accessRoles:mode==='staff'?['staff']:mode==='super'?['admin']:['teacher','admin','staff'],mustChangePassword:false};
 const c=await browser.newContext({viewport:{width,height:940},serviceWorkers:'block'});
 await c.addInitScript(({user,lang,theme})=>{
  const enc=s=>btoa(JSON.stringify(s)).replaceAll('=','').replaceAll('+','-').replaceAll('/','_');
  const token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:user.id,role:user.role,exp:Math.floor(Date.now()/1000)+3600})+'.qa-only';
  sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user,token,refreshToken:'qa-refresh'},version:0}));
  localStorage.setItem('kcs-ui',JSON.stringify({state:{language:lang,theme},version:0}));
 },{user,lang,theme});
 const p=await c.newPage(),errors=[],requests=[],unknown=new Set();
 const state={failNext:false,financeSettled:false,writes:0};
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.replace(/^\/api/,'');
  requests.push({path,search:url.search,method:req.method(),workspace:req.headers()['x-nexus-workspace']});
  let data=[],status=200;
  if(req.method()!=='GET'){state.writes++;status=405;data={};}
  else if(path==='/auth/me')data=user;
  else if(path.includes('/avatar/'))data={avatar:null};
  else if(path==='/registry/directory'){
   if(mode!=='super')assert.equal(url.searchParams.get('compact'),'1','Principal list must use existing lightweight previews');
   if(state.failNext){state.failNext=false;status=503;data={};}else data=directory;
  }
  else if(path==='/admin/staff-overview')data=overview;
  else if(path==='/finance/edupay-summary'){
   await new Promise(r=>setTimeout(r,12000));state.financeSettled=true;
   data={studentAccounts:[],paymentTrends:[],stats:{}};
  }
  else if(path==='/messages/contacts'||path==='/admissions'){
   await new Promise(r=>setTimeout(r,12000));data=[];
  }
  else if(path==='/entity-archives')data=[];
  else if(path==='/admin/overview')data={stats:{},recentActivity:[],trends:[],population:[],applications:[]};
  else if(path==='/admin/analytics')data={stats:{},attendance:[],courses:[],enrollmentTrend:[],departmentPerformance:[],atRisk:[]};
  else if(path==='/notifications')data=[];
  else if(path.startsWith('/auth/avatar'))data={avatar:null};
  else if(path.includes('workspace'))data=[];
  else if(path.includes('/calendar')||path.includes('academic-calendar'))data={calendars:[],closedPeriods:[],activeAcademicYear:'2026-2027',activeEntryTerm:'Semester 1 · Quarter 2'};
  else if(path.includes('employees'))data=[];
  else if(path.includes('teaching-attendance'))data={sessions:[],summary:{},schedule:[],today:[]};
  else if(path.includes('students'))data=[];
  else {unknown.add(path);data=[];}
  try{await route.fulfill({status,contentType:'application/json',body:JSON.stringify({success:status===200,data,...(status===503?{message:'QA temporary upstream outage'}:{})})});}catch{}
 });
 return{c,p,errors,requests,state,unknown};
}
(async()=>{
 const b=await chromium.launch({headless:true}),results=[];
 try{
  for(const[lang,width,theme]of[['en',1440,'dark'],['fr',390,'light'],['fr',768,'dark']]){
   const q=await context(b,{mode:'principal',lang,width,theme}),{p}=q;
   await p.goto(origin+'/admin/students',{waitUntil:'domcontentloaded'});
   await p.locator('main').getByText('QA-S001',{exact:true}).waitFor({timeout:10000});
   assert.equal(q.state.financeSettled,false,'Directory must display before slow finance request');
   assert(q.requests.some(r=>r.path==='/registry/directory'&&r.workspace==='admin'));
   const parentsLink=p.locator('a[href="/admin/parents"]:visible').first();
   if(!await parentsLink.count()){
    await p.locator('button[aria-expanded="false"]:visible').first().click();
   }
   await p.locator('a[href="/admin/parents"]:visible').first().click();
   await p.locator('main table').getByText('QA Family Alpha',{exact:true}).waitFor({timeout:5000});
   const select=p.getByRole('combobox',{name:lang==='fr'?'Filtrer le registre par classe':'Filter registry by class'});
   await select.selectOption('Grade 7');
   assert.equal(await p.locator('main tbody tr').count(),1);
   await p.getByRole('button',{name:lang==='fr'?'Réinitialiser les filtres':'Reset filters',exact:true}).click();
   assert.equal(await p.locator('main tbody tr').count(),2);
   q.state.failNext=true;
   await p.locator('.principal-refresh').click();
   const retry=p.getByRole('button',{name:lang==='fr'?'Réessayer le registre':'Retry registry',exact:true});
   await retry.waitFor({timeout:5000});
   assert.equal(await p.locator('main tbody tr').count(),2,'Last valid parents must remain visible');
   await retry.click();
   await retry.waitFor({state:'detached',timeout:5000});
   assert(q.requests.some(r=>r.path==='/registry/directory'&&r.search.includes('force=1')));
   await p.screenshot({path:artifactDir+'/principal-parents-'+lang+'-'+width+'-'+theme+'.png',fullPage:false});
   assert.deepEqual(q.errors,[],'No real portal render errors');
   assert.equal(q.state.writes,0);
   results.push({mode:'principal',lang,width,theme,listsVisibleBeforeFinance:true,compact:true,retry:true,lastDirectoryPreserved:true,pageErrors:q.errors,unknownEndpoints:[...q.unknown]});
   await q.c.close();
   console.log('principal passed',lang,width);
  }
  const q=await context(b,{mode:'super',lang:'fr',width:1440,theme:'dark'}),{p}=q;
  for(const section of ['parents','students','employees']){
   await p.goto(origin+'/admin/'+section,{waitUntil:'domcontentloaded'});
   const shortcut=p.locator('main a[href="/admin/student-archives"]').first();
   await shortcut.waitFor({timeout:15000});
   await shortcut.click();
   await p.waitForURL(origin+'/admin/student-archives',{timeout:10000});
   await p.locator('main').getByRole('heading',{name:'Archives et restauration',exact:true}).waitFor({timeout:10000});
  }
  await p.goto(origin+'/admin/parents',{waitUntil:'domcontentloaded'});
  await p.locator('aside a[href="/admin/student-archives"]:visible').first().click();
  await p.waitForURL(origin+'/admin/student-archives',{timeout:10000});
  await p.goto(origin+'/portal/admin/student-archives?kind=parent#recovery',{waitUntil:'domcontentloaded'});
  await p.waitForURL(origin+'/admin/student-archives?kind=parent#recovery',{timeout:10000});
  await p.locator('main').getByRole('heading',{name:'Archives et restauration',exact:true}).waitFor();
  assert.deepEqual(q.errors,[]);
  assert.equal(q.state.writes,0);
  results.push({mode:'super',allThreeShortcutsInternal:true,legacyLinkRedirect:true,queryAndHashPreserved:true,pageErrors:q.errors,unknownEndpoints:[...q.unknown]});
  await q.c.close();
  fs.writeFileSync(artifactDir+'/browser-results.json',JSON.stringify({passed:true,results},null,2));
  console.log(JSON.stringify({passed:true,results}));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
