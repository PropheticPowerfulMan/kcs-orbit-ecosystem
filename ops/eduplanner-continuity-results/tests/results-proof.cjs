const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('/runtime/node_modules/playwright');
const base='https://eduplanner-entry-qa.test',visibility={enabled:true,grades:true,reportCards:true,transcripts:false,revision:1};
const period=(y,q)=>`${y}::Semester ${q<=2?1:2} · Quarter ${q}::APPROVED`;
const grade=(id,y,q,n)=>({id,studentId:'child-a',courseId:'math',course:{id:'math',name:'Mathematics',credits:1},period:period(y,q),score:n,maxScore:100,percentage:n,letterGrade:'B',createdAt:'2026-11-28T10:00:00Z'});
const grades=[grade('q1','2026-2027',1,80),grade('q2','2026-2027',2,60),grade('old','2025-2026',1,30)],bgrades=[grade('b','2025-2026',4,72)];
const summary={academicYear:'2026-2027',term:'Semester 1 · Quarter 1',average:80,gpa:3,attendanceRate:95,publishedGrades:3,pendingAssignments:0,overdueAssignments:0,enrolledCourses:1};
const card=(y,q)=>({id:'card-'+y+'-'+q,term:y+' · Semester '+(q<=2?1:2)+' · Quarter '+q,average:y==='2026-2027'?80:30,publicationStatus:'POSTED_TO_PORTAL'}),cards=[card('2026-2027',1),card('2025-2026',1)];
const child=(id,name,sum)=>({id:'orbit-'+id,localProfileId:id,studentNumber:'DEMO-'+id,grade:'Grade 9',section:'A',user:{firstName:name,lastName:'Demonstration'},academicSummary:sum,academicVisibility:visibility,academicAccess:{allowed:true}});
const children=[child('child-a','Amina',summary),child('child-b','David',{...summary,academicYear:'2025-2026',term:'Semester 2 · Quarter 4',average:72})];
(async()=>{const browser=await chromium.launch({args:['--ignore-certificate-errors']}),results=[];
for(const role of ['student','parent'])for(const width of [390,820,1440])for(const language of ['en','fr'])for(const theme of ['light','dark']){
 const c=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width,height:1000}}),user={id:'qa-'+role,role,firstName:'Test',lastName:'Demonstration',permissions:[]};let calls=0,fail=false,delay=false;
 await c.addInitScript(({user,language,theme})=>{sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user,token:'private-fixture-token',refreshToken:'private-fixture-refresh'},version:0}));localStorage.setItem('kcs-ui',JSON.stringify({state:{language,theme},version:0}))},{user,language,theme});
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(!['http:','https:'].includes(u.protocol))return r.continue();if(u.origin!==base)return r.abort();if(!u.pathname.startsWith('/api/'))return r.continue();let data=[];
 if(u.pathname.endsWith('/auth/me'))data=user;
 else if(u.pathname.endsWith('/students/me/overview'))data={profile:{id:'child-a',studentNumber:'DEMO-A',grade:'Grade 9',user},academicSummary:summary,academicVisibility:visibility,grades,reportCards:cards,assignments:[],attendance:[],timetable:[],transcripts:[]};
 else if(u.pathname.endsWith('/students/me/children'))data=children;
 else if(/\/students\/child-[ab]\/results$/.test(u.pathname)){
  calls++;if(delay)await new Promise(ok=>setTimeout(ok,700));if(fail)return r.fulfill({status:400,json:{success:false,message:'Controlled period error'}});
  const y=u.searchParams.get('academicYear'),term=u.searchParams.get('term'),match=v=>{const t=v.includes('::')?v.split('::')[1]:v.slice(12);return term==='Annual final'||t===term||(!term.includes('Quarter')&&t.startsWith(term+' · '))};
  const rows=(u.pathname.includes('child-b')?bgrades:grades).filter(g=>g.period.startsWith(y+'::')&&match(g.period)),rc=cards.filter(c=>c.term.startsWith(y+' · ')&&match(c.term));const average=rows.length?rows.reduce((s,g)=>s+g.percentage,0)/rows.length:null;
  data={grades:rows,reportCards:rc,academicSummary:{academicYear:y,term,average,gpa:average===null?null:2,publishedGrades:rows.length}};
 }else if(/\/students\/child-[ab]\/grades$/.test(u.pathname))data=u.pathname.includes('child-b')?bgrades:grades;
 else if(u.pathname.includes('report-cards'))data=u.pathname.includes('child-b')?[]:cards;
 else if(u.pathname.includes('clearance'))data={eligible:true,accountMatched:true,balance:0,parentName:'Synthetic Family',synchronizedAt:'2026-12-04T08:00:00Z'};
 if(u.pathname.includes('academic-calendar')&&u.pathname.endsWith('/current'))return r.fulfill({json:{success:true,calendar:{name:'2026-2027',startDate:'2026-09-07',endDate:'2027-06-11',isCurrent:true,status:'PUBLISHED',periods:[]}}});
 return r.fulfill({json:{success:true,data}});
 });
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'/portal/'+role,{waitUntil:'networkidle'});
 const f=p.locator('[data-academic-result-filters]').first(),fields=f.locator('select');await f.waitFor();assert.equal(await fields.nth(0).inputValue(),'2026-2027');assert.equal(await fields.nth(2).inputValue(),'1');
 await fields.nth(0).selectOption('2025-2026');await p.waitForFunction(()=>document.querySelector('[data-academic-result-filters]')?.getAttribute('aria-busy')==='false');assert.match(await p.locator('[data-academic-result-period]').first().innerText(),/2025-2026/);assert.equal(await fields.nth(1).inputValue(),'all');
 await fields.nth(1).selectOption('1');await fields.nth(2).selectOption('1');await p.waitForFunction(()=>document.querySelector('[data-academic-result-filters]')?.getAttribute('aria-busy')==='false');assert.match(await p.locator('[data-academic-result-period]').first().innerText(),/(?:Trimestre|Quarter) 1/);
 if(role==='student'){assert.equal(await p.locator('[data-course-period]').count(),1);assert.match(await p.locator('[data-course-period]').innerText(),/30.00%/)}else{assert.equal(await p.locator('.pf-grade').count(),1);assert.match(await p.locator('.pf-grade').innerText(),/30/)}
 await fields.nth(1).selectOption('2');await fields.nth(2).selectOption('4');await p.waitForFunction(()=>document.querySelector('[data-academic-result-filters]')?.getAttribute('aria-busy')==='false');assert.equal(await p.locator(role==='student'?'[data-course-period]':'.pf-grade').count(),0,'Empty period must not fall back to other records');
 if(width===1440&&language==='en'&&theme==='light'){
  fail=true;await fields.nth(0).selectOption('2026-2027');await f.getByRole('alert').waitFor();assert.equal(await p.locator(role==='student'?'[data-course-period]':'.pf-grade').count(),0);fail=false;await f.getByRole('button',{name:'Retry',exact:true}).click();await p.waitForFunction(()=>document.querySelector('[data-academic-result-filters]')?.getAttribute('aria-busy')==='false');await f.getByRole('alert').waitFor({state:'hidden'});
 }
 if(role==='parent'){
  delay=true;await fields.nth(0).selectOption('2025-2026');const picker=p.getByRole('button',{name:/^(Choose a child|Choisir un enfant)/});await picker.click();await p.getByRole('option').filter({hasText:'David'}).click();await p.waitForTimeout(900);assert.equal(await fields.nth(2).inputValue(),'4');assert.match(await p.locator('.pf-grade').innerText(),/72/);assert.doesNotMatch(await p.locator('.pf-grade').innerText(),/2026-2027/);assert.match(await p.locator('[data-academic-result-period]').first().innerText(),/(?:Trimestre|Quarter) 4/);
 }
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);assert.ok(calls>=4);assert.deepEqual(errors,[]);await p.screenshot({path:`/qa/results-${role}-${width}-${language}-${theme}.png`});results.push({role,width,language,theme,yearSemesterQuarter:true,emptyPeriod:true,staleChildProtected:role==='parent'});await c.close();console.log('RESULTS_PASS',role,width,language,theme)
}
await browser.close();fs.writeFileSync('/qa/results-proof-results.json',JSON.stringify({status:'PASS',results},null,2));console.log('RESULT_FILTERS_PASS',results.length)
})().catch(e=>{console.error(e.stack);process.exit(1)});
