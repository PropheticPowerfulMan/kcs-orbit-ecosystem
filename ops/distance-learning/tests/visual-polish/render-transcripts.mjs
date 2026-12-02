import {createRequire} from 'node:module'
const puppeteer=createRequire('/app/server.mjs')('puppeteer-core')
import {readFile} from 'node:fs/promises'
const browser=await puppeteer.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND']})
try{for(const edition of process.argv.slice(2)){
 const page=await browser.newPage()
 await page.setJavaScriptEnabled(false)
 await page.setRequestInterception(true)
 page.on('request',request=>/^(data:|about:)/i.test(request.url())?request.continue():request.abort('blockedbyclient'))
 await page.setContent(await readFile('/qa/transcript-'+edition+'.html','utf8'),{waitUntil:'load',timeout:25000})
 await page.emulateMediaType('print')
 await page.evaluate(()=>document.fonts.ready)
 await page.pdf({path:'/qa/transcript-'+edition+'.pdf',format:'A4',preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false,timeout:25000})
 console.log('RENDERED',edition)
 await page.close()
}}finally{await browser.close()}
