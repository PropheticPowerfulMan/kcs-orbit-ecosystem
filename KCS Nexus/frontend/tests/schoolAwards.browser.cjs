
const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const{createHmac}=require('node:crypto'),fs=require('fs'),assert=require('node:assert/strict');
const origin=process.env.NEXUS_TEST_URL||'http://localhost:8096';
const proof=process.env.AWARD_QA_ARTIFACTS||'test-results/school-awards';fs.mkdirSync(proof,{recursive:true});
const user={id:'configured-superadmin',role:'admin',firstName:'QA',lastName:'SUPERADMIN',email:'qa-awards-admin@example.invalid',permissions:[],accessRoles:['admin']};
const enc=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const unsigned=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:user.id,role:'admin',exp:Math.floor(Date.now()/1000)+7200});
const token=unsigned+'.'+createHmac('sha256','qa-awards-jwt-secret-20261215').update(unsigned).digest('base64url');
const k4={id:'qa-awards-k4',studentNumber:'QA-K4-001',grade:'K4',section:'A',user:{firstName:'K4 SAMPLE',lastName:'QA'},parentLinks:[]};
const g12={id:'qa-awards-g12',studentNumber:'QA-G12-001',grade:'Grade 12',section:'A',user:{firstName:'SAMPLE LEARNER',lastName:'QA'},parentLinks:[]};
async function drain(p,lang){for(let i=0;i<3;i++){const close=p.getByRole('alertdialog').getByRole('button',{name:lang==='fr'?'Fermer':'Close',exact:true});if(!await close.count())break;await close.click()}}
(async()=>{const browser=await chromium.launch({headless:true});const results=[];
try{
 for(const[lang,width,theme]of[['en',1440,'dark'],['fr',390,'light'],['fr',768,'dark']]){
  const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block',acceptDownloads:true}),p=await context.newPage(),errors=[],writes=[];
  await context.addInitScript(({user,token,lang,theme})=>{sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user,token,refreshToken:'qa-only-refresh'},version:0}));localStorage.setItem('kcs-ui',JSON.stringify({state:{language:lang,theme},version:0}))},{user,token,lang,theme});
  p.on('pageerror',e=>errors.push(e.message));
  let staleHistoryPending=width===1440;
  await p.route('**/api/**',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname;
   if(path.startsWith('/api/school-awards')||path==='/api/academic-records/certificates/verify'){
    if(req.method()!=='GET')writes.push({path,body:req.postDataJSON()});
    if(path==='/api/school-awards'&&req.method()==='GET'&&staleHistoryPending){staleHistoryPending=false;const response=await route.fetch();await new Promise(resolve=>setTimeout(resolve,2500));return route.fulfill({response})}
    return route.continue();
   }
   let data=[];
   if(path==='/api/auth/me')data=user;
   else if(path==='/api/academic-records/student-registry')data=[k4,g12];
   else if(path==='/api/auth/document-assets')data={signatureImage:'',officialSealImage:''};
   else if(path==='/api/academic-records/official-signatures')data={principal:{name:'QA SAMPLE PRINCIPAL'},headOfSchool:{name:'QA SAMPLE HEAD'}};
   else if(path.includes('/calendar'))data={calendars:[],closedPeriods:[]};
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data})});
  });
  await p.goto(origin+'/admin/certificates',{waitUntil:'domcontentloaded'});
  await p.getByRole('heading',{name:lang==='fr'?'Certificats et diplômes KCS':'KCS Certificates & Diplomas',exact:true}).waitFor();
  assert(await p.evaluate(()=>isSecureContext&&Boolean(crypto.subtle)),'Local QA must match the secure production context');
  const studio=p.locator('[data-signature-studio]')
  const studioTab=p.getByRole('button',{name:lang==='fr'?'Signatures officielles':'Official signatures',exact:true})
  await studioTab.click()
  await studio.locator('[data-signer=administrator]').waitFor()
  assert.equal(await studio.locator('[data-signer]').count(),4)
  const [model,rules]=await studio.getByRole('combobox').all()
  assert.equal(await model.locator('option').count(),15)
  assert.equal(await rules.inputValue(),'administrator')
  await model.selectOption('bookworm');assert.equal(await rules.inputValue(),'headOfSchool')
  await model.selectOption('diploma');assert.equal(await rules.inputValue(),'head_st')
  await studio.locator('[data-signer=st]').click()
  if(width===1440){
   const picture=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=480;c.height=100;const ctx=c.getContext('2d');ctx.font='36px sans-serif';ctx.fillText('QA ONLY',60,65);return c.toDataURL()})
   await studio.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(picture.split(',')[1],'base64')})
   await studio.getByRole('textbox').fill('QA Director')
   const save=studio.getByRole('button',{name:'Save signature',exact:true})
   assert(await save.isDisabled())
   await studio.getByRole('checkbox').check()
   await save.click()
   await studio.getByText('Saved for future documents.',{exact:true}).waitFor()
   await studio.getByRole('button',{name:'Remove',exact:true}).click()
   await studio.getByRole('dialog').waitFor()
   await studio.getByRole('button',{name:'Cancel',exact:true}).click()
  }
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Signer layout fits')
  await p.screenshot({path:proof+'/signers-'+width+'.png'})
  await p.getByRole('button',{name:lang==='fr'?'Certificats scolaires':'School certificates',exact:true}).click()
  let existingJustified=false;
  if(width===1440){
   for(const kind of['completion','attendance']){
    if(kind==='attendance')await p.locator('select:has(option[value="attendance"])').selectOption('attendance');
    const label=kind==='completion'?'Generate official certificate':'Generate certificate';
    const [popup]=await Promise.all([p.waitForEvent('popup'),p.getByRole('button',{name:label,exact:true}).first().click()]);
    try{await popup.locator('.administrative-body').waitFor({timeout:12000})}catch(error){console.error('POPUP DEBUG',await popup.locator('body').innerText(),JSON.stringify(errors),await p.evaluate(()=>({secure:isSecureContext,crypto:Boolean(crypto.subtle)})));await popup.screenshot({path:proof+'/popup-debug.png'});throw error}
    assert.equal(await popup.locator('.administrative-body').evaluate(el=>getComputedStyle(el).textAlign),'justify');
    assert.equal(await popup.locator('.signature').count(),kind==='attendance'?1:2)
    assert((await popup.locator('.bottom').innerText()).includes(kind==='attendance'?'School Administrator':'Director of Curriculum'))
    await popup.pdf({path:proof+'/browser-existing-'+kind+'-en.pdf',printBackground:true,preferCSSPageSize:true});
    await popup.close();await drain(p,lang);
   }
   existingJustified=true;
  }
  await p.getByRole('button',{name:lang==='fr'?'Prix de fin d’année':'Year-end awards',exact:true}).click();
  const panel=p.locator('[data-year-end-awards]');
  const category=panel.getByRole('combobox',{name:lang==='fr'?'Type de distinction':'Award category',exact:true});
  await category.locator('option').last().waitFor({state:'attached'});assert.equal(await category.locator('option').count(),12);
   await category.selectOption('high_school_honors');
   await panel.getByText('Grade 12',{exact:true}).first().waitFor();
   assert.equal(await panel.getByRole('checkbox',{name:/K4 SAMPLE/}).count(),0);
   await category.selectOption('bookworm');
  await panel.getByRole('textbox',{name:lang==='fr'?'Année scolaire des prix':'Award academic year',exact:true}).fill('2026-2027');
  await panel.getByRole('combobox',{name:lang==='fr'?'Filtrer les bénéficiaires par classe':'Filter recipients by grade'}).selectOption('Grade 12');
  const learner=panel.getByRole('checkbox',{name:(lang==='fr'?'Sélectionner ':'Select ')+'QA SAMPLE LEARNER',exact:true});
  await learner.check();
  const issue=panel.getByRole('button',{name:lang==='fr'?'Émettre les certificats':'Issue certificates',exact:true});
  assert(await issue.isDisabled());
  await panel.getByRole('checkbox',{name:lang==='fr'?'Confirmer les critères d’attribution':'Confirm award eligibility',exact:true}).check();
  const response=p.waitForResponse(r=>r.url().includes('/school-awards/issue')&&r.request().method()==='POST');
  await issue.click();
  await p.getByRole('alertdialog').getByRole('button',{name:lang==='fr'?'Confirmer':'Confirm',exact:true}).click();
  const r=await response;assert.equal(r.status(),200);const award=(await r.json()).data[0];
  await p.getByRole('alertdialog').getByRole('button',{name:lang==='fr'?'Fermer':'Close',exact:true}).click();
  const row=panel.locator('article').filter({hasText:award.documentId});await row.waitFor();
  if(width===1440){await p.waitForTimeout(2800);assert.equal(await row.count(),1,'A delayed older history response must not remove the newly issued certificate')}
  const pdfLanguage=width===768?'fr':'en';
  if(pdfLanguage==='fr')await panel.getByRole('combobox',{name:'Langue du PDF à consulter',exact:true}).selectOption('fr');
  await row.getByRole('button',{name:lang==='fr'?'Voir / Télécharger':'View / Download',exact:true}).click();
  const dialog=p.getByRole('dialog');await dialog.locator('[data-pdf-reader][aria-busy="false"]').waitFor({timeout:30000});
  assert((await dialog.locator('[data-pdf-page-text]').innerText()).includes('QA SAMPLE LEARNER'));
  const box=await dialog.boundingBox();assert(box&&Math.abs(box.x+box.width/2-width/2)<3&&Math.abs(box.y+box.height/2-500)<3,'PDF window must be centred');
  assert(box.width>=width-30 && box.height>=970,'Use the available viewport for the award preview');
  const sheet=dialog.locator('.handbook-pdf-sheet');
  const bounds=await sheet.boundingBox();
  assert(bounds && bounds.height>=740,'The PDF sheet uses the space between header and actions');
  assert(await dialog.locator('.school-form-dialog-body').evaluate(el=>el.scrollHeight<=el.clientHeight+1),'Only the sheet scrolls');
  const fit=dialog.locator('button.preview-fit');
  await fit.click();
  await p.waitForFunction(()=>{const sheet=document.querySelector('.award-preview .handbook-pdf-sheet');return sheet?.querySelector('canvas')&&sheet.scrollHeight<=sheet.clientHeight+1});
  await fit.click();
  const before=await dialog.locator('footer').boundingBox();
  await sheet.evaluate(el=>{el.scrollTop=el.scrollHeight});
  assert.deepEqual(await dialog.locator('footer').boundingBox(),before,'Actions stay visible while reading');
  const [download]=await Promise.all([p.waitForEvent('download'),dialog.getByRole('button',{name:lang==='fr'?'Télécharger le PDF':'Download PDF',exact:true}).click()]);
  assert(download.suggestedFilename().endsWith(' - '+pdfLanguage.toUpperCase()+'.pdf'));
  await download.saveAs(proof+'/browser-download-'+lang+'-'+width+'.pdf');
  await p.screenshot({path:proof+'/award-preview-'+lang+'-'+width+'-'+theme+'.png',fullPage:false});
  await dialog.getByRole('button',{name:lang==='fr'?'Fermer':'Close',exact:true}).last().click();
  await row.getByRole('button',{name:lang==='fr'?'Envoi et suivi':'Send and track',exact:true}).click();
  const delivery=p.getByRole('dialog');
  await delivery.getByRole('checkbox',{name:/QA SAMPLE PARENT/}).check();
  const mailSelect=delivery.getByRole('combobox');await mailSelect.selectOption('fr');
  const send=delivery.getByRole('button',{name:lang==='fr'?'Confirmer l’envoi':'Confirm delivery',exact:true});assert(await send.isDisabled());
  await delivery.getByRole('checkbox',{name:lang==='fr'?'J’ai vérifié le bénéficiaire, les parents sélectionnés et la langue du message.':'I have checked the award recipient, selected parents and email language.',exact:true}).check();
  const sent=p.waitForResponse(r=>r.url().includes('/school-awards/'+award.id+'/deliver')&&r.request().method()==='POST');await send.click();const sentResponse=await sent;assert.equal(sentResponse.status(),200);assert.equal((await sentResponse.json()).data.recipients,3);
  await delivery.getByText('parent-a@example.invalid',{exact:true}).waitFor();assert((await delivery.innerText()).includes(lang==='fr'?'En attente d’envoi':'Queued for sending'));
  assert(!(await delivery.innerText()).includes(lang==='fr'?'Réception confirmée par le parent':'Receipt confirmed by parent'));
  await p.screenshot({path:proof+'/award-delivery-'+lang+'-'+width+'-'+theme+'.png',fullPage:false});
  await delivery.getByRole('button',{name:lang==='fr'?'Fermer':'Close',exact:true}).last().click();
  await category.selectOption('most_involved_parent');
  await panel.getByRole('textbox',{name:lang==='fr'?'Rechercher un bénéficiaire':'Search recipients'}).fill('QA SAMPLE PARENT');
  const parent=panel.getByRole('checkbox',{name:(lang==='fr'?'Sélectionner ':'Select ')+'QA SAMPLE PARENT',exact:true});await parent.waitFor();assert(!await panel.getByRole('checkbox',{name:(lang==='fr'?'Sélectionner ':'Select ')+'QA SAMPLE LEARNER',exact:true}).count());
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'No application-wide horizontal overflow');
  assert.deepEqual(errors,[]);
  results.push({lang,width,theme,existingCertificateTextJustified:existingJustified,twelveCategories:true,realIssueAndSavedPdf:true,pdfCentred:true,download:true,targetedEmailQueued:true,englishAttachment:true,queuedNotClaimedReceived:true,parentTargeting:true,pageErrors:errors});
  await context.close();
 }
 fs.writeFileSync(proof+'/browser-results.json',JSON.stringify({passed:true,results},null,2));console.log(JSON.stringify({passed:true,results}));
}finally{await browser.close()}})().catch(error=>{console.error(error);process.exitCode=1});
