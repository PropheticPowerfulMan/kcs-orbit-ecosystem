const fs = require('fs'), assert = require('node:assert/strict'), {chromium} = require('/runtime/node_modules/playwright');
const base = 'https://result-period-qa.test', boundary = 'result-period-context-20261203';
const period = q => `2026-2027::Semester 1 · Quarter ${q}::APPROVED`;
const grade = (id, p, score) => ({id, courseId:'math', course:{id:'math', name:'Mathematics', code:'MATH'}, period:p, score, maxScore:100, percentage:score, letterGrade:'B', createdAt:'2026-11-28T10:00:00Z'});
const grades = [grade('a1',period(1),80),grade('a2',period(1),90),grade('a3',period(2),50),grade('a4','2025-2026::Semester 1 · Quarter 1::APPROVED',30)];
const visibility = {enabled:true, grades:true, reportCards:true, transcripts:false, revision:1};
const summary = {academicYear:'2026-2027',term:'Semester 1 · Quarter 1',average:85,gpa:3,attendanceRate:95,publishedGrades:4,pendingAssignments:0,overdueAssignments:0,enrolledCourses:1};
const card = {id:'card-one',term:'2026-2027 · Semester 1 · Quarter 1',average:85,publicationStatus:'POSTED_TO_PORTAL'};
const child = (id, name, academicSummary) => ({id:'orbit-'+id,localProfileId:id,studentNumber:'DEMO-'+id,grade:'Grade 9',section:'A',user:{id:'user-'+id,firstName:name,lastName:'Demonstration'},academicSummary,academicVisibility:visibility,academicAccess:{allowed:true}});
const children = [child('child-a','Amina',summary),child('child-b','David',{...summary,academicYear:'2025-2026',term:'Semester 2 · Quarter 4',average:72})];
function luminance(rgb){const c=rgb.match(/[\d.]+/g).slice(0,3).map(n=>{let v=+n/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*c[0]+.7152*c[1]+.0722*c[2]}
function contrast(a,b){const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
(async()=>{
 const browser=await chromium.launch({args:['--ignore-certificate-errors']}),results=[];
 for(const role of ['student','parent'])for(const width of [390,820,1440])for(const language of ['en','fr'])for(const theme of ['light','dark']){
  const user={id:'documentation-'+role,role,firstName:'Test',lastName:'Demonstration',email:'test@example.invalid',permissions:[]};
  const c=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width,height:1000}}),errors=[];
  await c.addInitScript(({user,language,theme})=>{localStorage.setItem('kcs-ui',JSON.stringify({state:{language,theme},version:0}));sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user,token:'private-fixture-token',refreshToken:'private-fixture-refresh'},version:0}))},{user,language,theme});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());if(!['http:','https:'].includes(u.protocol))return r.continue();
   if(u.origin!==base)return r.abort();if(!u.pathname.startsWith('/api/'))return r.continue();
   let data=[];
   if(u.pathname.endsWith('/auth/me'))data=user;
   else if(u.pathname.endsWith('/students/me/overview'))data={profile:{id:'child-a',studentNumber:'DEMO-A',grade:'Grade 9',section:'A',status:'ACTIVE',user},academicSummary:summary,academicVisibility:visibility,grades,assignments:[],timetable:[],attendance:[],reportCards:[card],transcripts:[]};
   else if(u.pathname.endsWith('/students/me/children'))data=children;
   else if(/\/students\/child-[ab]\/grades$/.test(u.pathname))data=u.pathname.includes('child-b')?[grade('b1','2025-2026::Semester 2 · Quarter 4::APPROVED',72)]:grades;
   else if(u.pathname.includes('report-cards'))data=[card];
   else if(u.pathname.includes('clearance'))data={eligible:true,accountMatched:true,balance:0,parentName:'Demonstration Family',synchronizedAt:'2026-12-03T08:00:00Z'};
   if(u.pathname.includes('academic-calendar')&&u.pathname.endsWith('/current'))return r.fulfill({json:{success:true,calendar:{name:'2026-2027',startDate:'2026-09-07',endDate:'2027-06-11',status:'PUBLISHED',isCurrent:true,periods:[]}}});
   return r.fulfill({json:{success:true,data}});
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  const response=await p.goto(base+'/portal/'+role,{waitUntil:'networkidle'});assert.equal(response.headers()['x-staging-boundary'],boundary);
  const context=p.locator('[data-academic-result-period]').first();await context.waitFor();
  assert.match(await context.innerText(),/2026-2027/);assert.match(await context.innerText(),/(?:Quarter|Trimestre) 1/);
  const colors=await context.evaluate(el=>{const s=getComputedStyle(el),dd=el.querySelector('dd'),r=el.getBoundingClientRect();return{background:s.backgroundColor,ink:getComputedStyle(dd).color,overflow:document.documentElement.scrollWidth>innerWidth+2,fits:r.width<=innerWidth+1}});
  assert.equal(colors.overflow,false);assert.equal(colors.fits,true);assert.ok(contrast(colors.background,colors.ink)>=4.5);
  if(role==='student'){
   const courses=p.locator('[data-course-period]');assert.equal(await courses.count(),3);
   for(const [raw,expected]of [[period(1),'85.00%'],[period(2),'50.00%']]){const item=courses.filter({has:p.locator(`[data-course-period="${raw}"]`)});const texts=await courses.evaluateAll(nodes=>nodes.map(n=>({period:n.dataset.coursePeriod,text:n.textContent})));assert.ok(texts.some(t=>t.period===raw&&t.text.includes(expected)));}
   await p.goto(base+'/portal/student/grades',{waitUntil:'networkidle'});
   const published=p.locator('[data-published-grades]');await published.waitFor();assert.equal(await published.locator('[data-published-grade]').count(),4);
   assert.doesNotMatch(await published.innerText(),/::APPROVED|::SUBMITTED/);
   const select=published.locator('select');const option=await select.locator('option').evaluateAll(nodes=>nodes.find(n=>n.textContent.includes('2026-2027')&&n.textContent.match(/(?:Quarter|Trimestre) 2/))?.value);assert.ok(option);await select.selectOption(option);assert.equal(await published.locator('[data-published-grade]').count(),1);assert.match(await published.innerText(),/50/);
   const reports=p.locator('[data-student-official-reports]');assert.match(await reports.locator('[data-academic-result-period]').innerText(),/2026-2027/);
   await p.screenshot({path:`/qa/student-grades-${width}-${language}-${theme}.png`});
  }else{
   assert.equal(await p.locator('.pf-grade [data-academic-result-period-label]').count(),4);
   await p.getByRole('button',{name:language==='fr'?'Choisir un enfant · Demonstration Amina':'Choose a child · Demonstration Amina'}).click();
   await p.getByRole('option').filter({hasText:'David'}).click();
   await p.waitForFunction(()=>document.querySelector('[data-academic-result-period]')?.textContent.includes('2025-2026'));
   await p.locator('.pf-grade').filter({hasText:/(?:Quarter|Trimestre) 4/}).waitFor();assert.equal(await p.locator('.pf-grade').count(),1);
   assert.doesNotMatch(await p.locator('.pf-grade').innerText(),/(?:Quarter|Trimestre) 1|2026-2027/);
   await p.goto(base+'/portal/parent/performance',{waitUntil:'networkidle'});const panel=p.locator('#parent-academic-panel');await panel.locator('table').waitFor();assert.doesNotMatch(await panel.innerText(),/::APPROVED/);assert.equal(await panel.locator('[data-academic-result-period-label]').count(),4);
   await p.screenshot({path:`/qa/parent-performance-${width}-${language}-${theme}.png`});
  }
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
  assert.deepEqual(errors,[]);results.push({role,width,language,theme,periodsExplicit:true,averagesSeparated:true,contrast:contrast(colors.background,colors.ink)});await c.close();console.log('PASS',role,width,language,theme);
 }
 await browser.close();fs.writeFileSync('/qa/browser-proof-results.json',JSON.stringify({status:'PASS',results},null,2));console.log('BROWSER_PASS',results.length);
})().catch(e=>{console.error(e.stack);process.exit(1)});
