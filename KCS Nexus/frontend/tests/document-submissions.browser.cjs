// Use an isolated local build. Browser requests never use real accounts.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core')
const assert = require('node:assert/strict')
const url = process.env.NEXUS_TEST_URL || 'http://localhost:8096'
const course = {id:'history-1',name:'Histoire',code:'HI1',grade:'Grade 9'}
const student = {userId:'alice',grade:course.grade,section:'A',studentNumber:'QA512',user:{lastName:'Étude',firstName:'Alice'}}
const old = {title:'Leçon de révision',fileName:'Début.pdf',fileSize:32,academicYear:'2025-2026',publishedAt:'2026-01-31T23:05:00Z',audienceMode:'COURSE'}
const item = {id:course.id,course,title:'Examen',fileName:'Test.pdf',fileSize:350,academicYear:'2026-2027',publishedAt:'2026-10-21T10:00:00Z',
  attachments:[{fileName:'Électricité.docx',fileSize:530},{fileName:'Support.pdf',fileSize:33}],
  targetUserIds:['alice'],audienceMode:'SELECTED',history:[old]}
async function test(browser,width,lang,theme,role,fault='') {
  let issue=fault, collection=0, legacy=0, roster=0
  const user={id:role==='teacher'?'qa-teacher':'alice',role,firstName:'Example',lastName:'QA',permissions:[],accessRoles:[role]}
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',acceptDownloads:true})
  const page=await context.newPage()
  page.setDefaultTimeout(8500)
  const errors=[],writes=[],downloads=[]
  page.on('pageerror',e=>errors.push(e.message))
  const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url')
  const token=enc({typ:'JWT'})+'.'+enc({sub:user.id,role,exp:Math.floor(Date.now()/1000)+7200})+'.test'
  await context.addInitScript(({user,token,lang,theme})=>{
    sessionStorage.setItem('kcs-auth',JSON.stringify({state:{user,token,refreshToken:'qa-only'},version:0}))
    localStorage.setItem('kcs-ui',JSON.stringify({state:{language:lang,theme},version:0}))
  },{user,token,lang,theme})
  await page.route('**/api/**',async r=>{
    const req=r.request(),u=new URL(req.url()),path=u.pathname
    let data=[]
    if(path==='/api/auth/me') data=user
    else if(path.includes('/calendar')) data={calendars:[],closedPeriods:[]}
    else if(path==='/api/syllabi') {
      legacy++
      return r.abort('failed')
    }
    else if(path==='/api/syllabi/') {
      collection++
      if(issue==='history') return r.fulfill({contentType:'text/html',body:'Unavailable'})
      if(issue==='archived') data=[{...old,id:course.id,course,documentVersion:old.publishedAt,history:[]}]
      else if(issue!=='empty') data=[role==='teacher'?item:{...item,audienceMode:undefined,targetUserIds:undefined}]
    }
    else if(path==='/api/syllabi/teacher-courses') {
      roster++
      if(issue==='courses') return r.fulfill({status:400,json:{success:false}})
      data=[{...course,syllabus:item,enrollments:[{student}]}]
    }
    else if(path==='/api/syllabi/history-1/download'){
      downloads.push([u.searchParams.get('version'),u.searchParams.get('attachment')])
      return r.fulfill({contentType:'application/octet-stream',body:'sample'})
    } else if(path==='/api/syllabi/history-1' && req.method()==='POST') {
      writes.push(req.postDataBuffer().toString())
      data={...item,delivery:{recipients:1,fileCount:2}}
    }
    await r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data})})
  })
  try {
    await page.goto(url+(role==='teacher'?'/portal/teacher/course-syllabi':'/course-syllabi'),{waitUntil:'domcontentloaded'})
    const history=page.locator('#document-history'),cards=history.locator('article')
    if(fault) {
      if(fault==='empty') {
        await history.getByText('No document has been published yet.').waitFor()
        assert.equal(await cards.count(),0)
      } else if(fault==='archived') {
        await cards.first().waitFor()
        assert.equal(await cards.count(),1)
        assert.match(await cards.first().innerText(),/Archived version/i)
        assert.doesNotMatch(await history.innerText(),/Examen|Test.pdf|Support.pdf/)
        const download=page.waitForEvent('download')
        await cards.first().getByRole('button',{name:/Download/}).click()
        assert.equal((await download).suggestedFilename(),old.fileName)
        assert.deepEqual(downloads,[[old.publishedAt,'0']])
      } else {
        const retry=page.locator('p[role=alert]').getByRole('button',{name:'Retry',exact:true})
        await retry.waitFor()
        if(role==='teacher') {
          await cards.last().waitFor()
          assert.equal(await cards.count(),2)
          assert.match(await history.innerText(),/Début.pdf/)
          if(fault==='courses') assert.equal(await page.locator('fieldset select').first().isDisabled(),true)
        } else assert.equal(await cards.count(),0)
        assert.doesNotMatch(await history.innerText(),/No document has been published yet/)
        issue=''
        await retry.click()
        await retry.waitFor({state:'hidden'})
        await cards.first().waitFor()
        assert.equal(await cards.count(),2)
        assert.ok(collection >= 2)
      }
      assert.equal(legacy,0)
      if(role==='student') assert.equal(roster,0)
      assert.deepEqual(errors,[])
      console.log('PASS',role,width,fault)
      return
    }
    await cards.first().waitFor()
    assert.equal(legacy,0)
    assert.equal(await cards.count(),2)
    assert.equal(await cards.last().locator('li').count(),1)
    assert.equal(await cards.first().locator('li').count(),3)
    assert.equal(await cards.first().getByRole('button',{name:/Read PDF|Lire le PDF/}).count(),2)
    const download=page.waitForEvent('download')
    await cards.first().locator('li').nth(1).getByRole('button').click()
    assert.equal((await download).suggestedFilename(),'Électricité.docx')
    assert.deepEqual(downloads,[[item.publishedAt,'1']])
    if(role==='student') {
      assert.equal(await page.locator('input[type=file]').count(),0)
      assert.equal(await history.locator('input[type=search]').count(),1)
    } else {
      const form=page.locator('fieldset').first()
      await form.locator('select').first().selectOption(course.id)
      await form.locator('input[pattern]').fill('2026-2027')
      await form.locator('[data-syllabus-audience]').getByText(/Alice/).first().click()
      const input=form.locator('input[type=file]')
      const file=name=>({name,mimeType:'application/pdf',buffer:Buffer.from('example')})
      await input.setInputFiles([file('one.pdf'),file('two.pdf')])
      await input.setInputFiles([file('three.pdf')])
      await form.getByRole('button',{name:/Remove three.pdf|Retirer three.pdf/}).click()
      await form.getByRole('button',{name:/Publish and notify|Publier et avertir/}).click()
      const dlg=page.getByRole('alertdialog').or(page.getByRole('dialog')).last()
      await dlg.waitFor()
      const details=await dlg.innerText()
      assert.match(details,/one.pdf/);assert.match(details,/two.pdf/);assert.match(details,/Alice/)
      const response=page.waitForResponse(r=>r.url().endsWith('/syllabi/history-1'))
      await dlg.getByRole('button').last().click()
      await response
      assert.equal(writes.length,1)
      assert.equal((writes[0].match(/name="file";/g)||[]).length,2)
      assert.match(writes[0],/SELECTED/);assert.match(writes[0],/\["alice"\]/)
      await page.waitForTimeout(400)
      const close=page.getByRole('button',{name:/^(Fermer|Close)$/})
      if(await close.count())await close.last().click()
    }
    await history.locator('button[aria-controls=submission-criteria]').click()
    await history.locator('input[type=search]').first().fill('electricite histoire')
    assert.equal(await cards.count(),1)
    if(role==='teacher') {
      await history.locator('input[type=search]').last().fill('alice etude')
      assert.equal(await cards.count(),1)
      await history.locator('input[type=search]').last().fill('unknown')
      assert.equal(await cards.count(),0)
    }
    await history.getByRole('button',{name:/Reset|Réinitialiser/}).click()
    await history.locator('input[type=date]').first().fill('2026-02-01')
    await history.locator('input[type=date]').last().fill('2026-02-01')
    assert.equal(await cards.count(),1)
    assert.match(await cards.first().innerText(),/Début.pdf/)
    await history.getByRole('button',{name:/Reset|Réinitialiser/}).click()
    const selects=history.locator('#submission-criteria select')
    await selects.nth(0).selectOption(course.id)
    await selects.nth(1).selectOption(course.grade)
    await selects.nth(2).selectOption('2026-2027')
    await selects.nth(3).selectOption('docx')
    await selects.nth(4).selectOption('current')
    if(role==='teacher') await selects.nth(5).selectOption('SELECTED')
    assert.equal(await cards.count(),1)
    assert.match(await cards.first().innerText(),/Électricité.docx/)
    await selects.nth(4).selectOption('archived')
    assert.equal(await cards.count(),0)
    await history.getByRole('button',{name:/Reset|Réinitialiser/}).click()
    await history.locator('select').last().selectOption('oldest')
    assert.match(await cards.first().innerText(),/Début.pdf/)
    assert.equal(await history.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true)
    assert.deepEqual(errors,[])
    console.log('PASS',role,width,lang,theme)
  } catch(e) {console.log('Failure',width,role,page.url(),errors,(await page.locator('body').innerText()).slice(-420));throw e}
  finally {await context.close()}
}
;(async()=>{
  const browser=await chromium.launch({headless:true})
  try {
    await test(browser,1440,'en','dark','teacher')
    await test(browser,390,'fr','light','teacher')
    await test(browser,768,'fr','dark','student')
    await test(browser,1280,'en','light','teacher','courses')
    await test(browser,390,'en','dark','teacher','history')
    await test(browser,768,'en','light','student','history')
    await test(browser,1280,'en','dark','student','archived')
    await test(browser,390,'en','light','student','empty')
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
