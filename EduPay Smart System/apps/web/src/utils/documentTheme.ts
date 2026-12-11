import { getUiLanguage,uiText } from "../uiText";

export const documentLogo = () => new URL(`${import.meta.env.BASE_URL}kcs.jpg`, location.href).href;
export function preparePrintHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (doc.querySelector('[data-kcs-document]')) return '<!doctype html>'+doc.documentElement.outerHTML;
  doc.documentElement.lang = getUiLanguage();
  doc.querySelectorAll('script, .watermark, .watermark-text, .watermark-logo-frame, .watermark-logo').forEach(n=>n.remove());
  // Templates retain all financial facts and user-authored text. Only their
  // presentation and print furniture are normalized here.
  doc.querySelectorAll('*').forEach(n=>{for(const a of Array.from(n.attributes))if(/^on/i.test(a.name))n.removeAttribute(a.name)});
  const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);let text:Node|null;while((text=walker.nextNode())){if(!text.parentElement?.closest('style,script,code,pre,[data-user-content]')&&text.textContent)text.textContent=uiText(text.textContent)}
  const legacyFooters=Array.from(doc.querySelectorAll('.footer,.foot,body>footer')).filter(n=>!n.querySelector('img,svg'));
  const footerNotes=legacyFooters.map(n=>n.textContent?.trim().replace(/\s+/g,' ')).filter(Boolean).join(' · ');legacyFooters.forEach(n=>n.remove());
  const content=doc.createElement('main');content.className='kcs-document-content';
  while(doc.body.firstChild)content.appendChild(doc.body.firstChild);
  const fr=doc.documentElement.lang.startsWith('fr'),logo=documentLogo();
  const header=doc.createElement('header');header.className='kcs-document-masthead';
  header.innerHTML='<img alt="Kinshasa Christian School"><div><b>Kinshasa Christian School</b><span>EDUPAY · '+(fr?'ADMINISTRATION FINANCIÈRE':'FINANCIAL ADMINISTRATION')+'</span></div><small>KCS<br>EXCELLENCE</small>';
  header.querySelector('img')!.src=logo;
  const watermark=doc.createElement('div');watermark.className='kcs-document-watermark';watermark.setAttribute('aria-hidden','true');const image=doc.createElement('img');image.src=logo;image.alt='';watermark.appendChild(image);
  const footer=doc.createElement('footer');footer.className='kcs-document-footer';footer.innerHTML='<span></span><span>kinshasachristianschool.org</span>';footer.firstElementChild!.textContent=footerNotes||'Kinshasa Christian School · EduPay';
  const layout=doc.createElement('table');layout.className='kcs-document-layout';
  const head=layout.createTHead().insertRow().insertCell();head.appendChild(header);
  const body=layout.createTBody().insertRow().insertCell();body.appendChild(content);
  const foot=layout.createTFoot().insertRow().insertCell();foot.appendChild(footer);
  doc.body.dataset.kcsDocument='true';doc.body.append(watermark,layout);
  const viewport=doc.createElement('meta');viewport.name='viewport';viewport.content='width=device-width, initial-scale=1';doc.head.appendChild(viewport);
  const style=doc.createElement('style');style.textContent=`
    @page{size:A4;margin:13mm}
    html{background:#e7ece9}body[data-kcs-document]{margin:0!important;color:#203c49!important;background:#fff!important;font-family:Arial,"Segoe UI",sans-serif!important;font-size:10.5px!important;line-height:1.65!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body[data-kcs-document] *{box-sizing:border-box}.kcs-document-layout{width:100%!important;border:0!important;border-collapse:collapse!important;table-layout:fixed!important}.kcs-document-layout>thead>tr>td,.kcs-document-layout>tbody>tr>td,.kcs-document-layout>tfoot>tr>td{padding:0!important;border:0!important;background:transparent!important}.kcs-document-layout>thead{display:table-header-group}.kcs-document-layout>tfoot{display:table-footer-group}.kcs-document-layout>thead>tr>td{padding-bottom:5mm!important}.kcs-document-layout>tfoot>tr>td{padding-top:4mm!important}.kcs-document-layout>tbody>tr{break-inside:auto!important}body[data-kcs-document] .kcs-document-content{position:relative;z-index:1;margin:0!important;padding:0!important;width:100%;min-width:0;max-width:none;background:transparent}
    .kcs-document-content :is(.page,.report,.sheet,.wrap,.container){max-width:100%!important;width:auto!important;margin:0!important;padding:0!important;box-shadow:none!important;background:transparent!important;border-radius:0!important}.kcs-document-content .report{overflow:visible!important}.kcs-document-content .content{padding:20px!important}
    .kcs-document-content h1{font-family:Georgia,"Times New Roman",serif!important;font-size:25px!important;letter-spacing:-.5px!important;color:#203c49!important;line-height:1.25!important;margin:12px 0!important}
    .kcs-document-content h2{font-size:14px!important;letter-spacing:.015em;color:#284f5e!important;border-bottom:1px solid #cbdad5!important;padding-bottom:7px;margin:20px 0 10px!important}
    .kcs-document-content :is(.hero,.report-header,.document-header){background:#edf3ed!important;color:#203c49!important;border:1px solid #d0ddd4!important;border-radius:12px!important;padding:22px!important}.kcs-document-content .hero :is(p,.eyebrow,.meta-badge){color:#58736f!important}.kcs-document-content .hero .brand img{border-radius:50%;background:#fff;padding:0}
    .kcs-document-content h3{font-size:12px!important;color:#284f5e!important;margin:14px 0 8px!important}
    .kcs-document-content :is(.logo,.school-logo,.brand-logo){width:43px!important;height:43px!important;object-fit:contain;border-radius:50%!important;padding:0!important;border:0!important}
    .kcs-document-content table{width:100%!important;border-collapse:collapse!important;font-size:9px!important;table-layout:auto!important}
    .kcs-document-content th{background:#284a59!important;color:#fff!important;text-align:left;padding:8px!important;font-size:8px!important;letter-spacing:.05em;text-transform:uppercase;border-color:#284a59!important}
    .kcs-document-content td{padding:7px!important;border-color:#d6dfda!important;overflow-wrap:anywhere;vertical-align:top}.kcs-document-content tbody tr:nth-child(even){background:#f0f4ef}
    .kcs-document-content tr,.kcs-document-content :is(.card,.signature-box,.summary-card){break-inside:avoid}.kcs-document-content h1,.kcs-document-content h2,.kcs-document-content h3{break-after:avoid}
    .kcs-document-content thead{display:table-header-group}.kcs-document-content tfoot{display:table-footer-group}.kcs-document-content :is(.footer,.foot,footer){position:static!important;margin-top:8px!important;color:#687d80!important;font-size:8px!important;break-inside:avoid}
    .kcs-document-content :is(.toolbar,.print-toolbar,button){display:none!important}.kcs-document-content img{max-width:100%}.kcs-document-content p{orphans:3;widows:3}
    .kcs-document-masthead{height:20mm;display:flex!important;align-items:center;gap:12px;border-top:3px solid #c6aa70!important;border-bottom:1px solid #b8cbc2!important;padding:7px 0!important;margin:0!important;background:transparent!important;color:#203c49!important}
    .kcs-document-masthead img{width:48px;height:48px;object-fit:contain;border-radius:50%}.kcs-document-masthead div{flex:1}.kcs-document-masthead b{display:block;font-family:Georgia,"Times New Roman",serif;font-size:19px;line-height:1.3}.kcs-document-masthead span{display:block;font-size:8px;letter-spacing:.12em;margin-top:5px;color:#657e7d}.kcs-document-masthead small{font-size:8px;letter-spacing:.11em;color:#7e6c44;text-align:right;line-height:1.6}
    .kcs-document-watermark{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:0;pointer-events:none}.kcs-document-watermark img{width:260px;height:260px;object-fit:contain;opacity:.045}
    .kcs-document-footer{display:flex!important;justify-content:space-between;align-items:flex-start;gap:12px;font-size:8px!important;line-height:1.4!important;color:#657b7d!important;border-top:1px solid #bccfc6!important;padding-top:7px!important;background:transparent!important}.kcs-document-footer span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}.kcs-document-footer span:last-child{flex-shrink:0}
    @media screen{body[data-kcs-document]{max-width:210mm!important;margin:22px auto!important;padding:22px 28px!important;min-height:297mm;box-shadow:0 7px 28px #213e491a}.kcs-document-masthead{margin-bottom:20px!important}.kcs-document-footer{margin-top:24px!important}.kcs-document-watermark{position:fixed}}
    @media print{html{background:white!important;height:auto!important;overflow:visible!important}body[data-kcs-document]{width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;overflow:visible!important;padding:0!important;box-shadow:none!important}.kcs-document-masthead,.kcs-document-footer{position:static!important;inset:auto!important}.kcs-document-watermark{position:fixed;top:50%;left:50%}}
  `;doc.head.appendChild(style);
  return '<!doctype html>'+doc.documentElement.outerHTML;
}

export async function waitForDocument(doc:Document){
  await Promise.race([Promise.all([doc.fonts?.ready.catch(()=>undefined)??Promise.resolve(),...Array.from(doc.images).map(image=>image.complete?Promise.resolve():new Promise<void>(resolve=>{image.addEventListener('load',()=>resolve(),{once:true});image.addEventListener('error',()=>resolve(),{once:true})}))]),new Promise(resolve=>setTimeout(resolve,8000))]);
}
