import {signerTitle,certificateSignerName} from './certificateNarrative'
import { frame, gold, navy } from './certificateFrame'
import type {certificateNarrative} from './certificateNarrative'

type Signer={image?:string|null;name?:string}
type Page={
  name:string; documentId:string; fingerprint:string; qr:string
  signers?:(Signer & {role:string})[]; principal?:Signer|null; headOfSchool?:Signer|null; seal?:string|null
  authenticated:boolean; language:'fr'|'en'; kind:'completion'|'attendance'
  narrative:ReturnType<typeof certificateNarrative>
}

const esc=(v:unknown)=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]||c))
const faces={
  school:'unifrakturmaguntia-latin-400-normal',pen:'great-vibes-latin-400-normal',
  roman:'eb-garamond-latin-500-normal',display:'eb-garamond-latin-600-normal',italic:'eb-garamond-latin-500-italic',
}
// The PDF renderer cannot fetch remote fonts. Embed each school-hosted face once per print job.
let pending:Promise<string>|undefined
async function fontRules(){
  const fonts=await Promise.all(Object.entries(faces).map(async ([face,file])=>{
    const res=await fetch('/certificates/'+file+'.woff',{cache:'force-cache',signal:AbortSignal.timeout(12000)})
    if(!res.ok)throw new Error('Certificate font unavailable')
    const bytes=new Uint8Array(await res.arrayBuffer())
    if(String.fromCharCode(...bytes.slice(0,4))!=='wOFF')throw new Error('Invalid font file')
    let binary=''
    for(const byte of bytes)binary+=String.fromCharCode(byte)
    return '@font-face{font-family:'+face+';src:url(data:font/woff;base64,'+btoa(binary)+') format("woff")}'
  }))
  return fonts.join('')
}
export function certificateFonts(){
  if(!pending)pending=fontRules().catch(()=>{pending=undefined;return ''})
  return pending
}
const engraving=frame(navy).map(({d,matrix,fill,stroke,line})=>
  '<path transform="matrix('+matrix.join(' ')+')" d="'+d+'" fill="'+(fill||'none')+'" stroke="'+(stroke||'none')+'" stroke-width="'+line+'"/>').join('')

export function certificatePage(page:Page,index=0){
  const {name,language,kind,narrative:n}=page
  const tr=(fr:string,en:string)=>language==='fr'?fr:en
  const label=kind==='completion'?tr('CERTIFICAT OFFICIEL DE RÉUSSITE','OFFICIAL CERTIFICATE OF COMPLETION'):tr('ATTESTATION DE FRÉQUENTATION','CERTIFICATE OF ATTENDANCE')
  const sign=(entry:Signer|null|undefined,role:string)=>`<div class="signature">
    <div class="ink">${page.authenticated&&entry?.image?`<img src="${esc(entry.image)}" alt="">`:''}</div>
    <b>${esc(certificateSignerName(entry?.name,language))}</b><span>${role===certificateSignerName(entry?.name,language)?"":role}</span></div>`
  const pair=page.signers
  const single=pair?.length===1
  const positioned=(index:number,fallback:Signer|null|undefined,title:string)=>{
    if(!pair?.length)return sign(fallback,title)
    if(index===0&&single)return '<div></div>'
    const signer=pair[single?0:index]
    return sign(signer,signerTitle(signer.role,language))
  }
  const logo=new URL('/user-manuals/kcs-logo.png',window.location.origin).href
  const script=/[a-zà-öø-ÿ]/.test(name)&&name!==name.toLocaleUpperCase()
  const long=name.length>(script?47:38)
  const id='arch-'+index
  return `<main class="sheet">
  <img class="watermark" src="${logo}" alt="">
  <svg class="art" viewBox="0 0 841.89 595.28" xmlns="http://www.w3.org/2000/svg">
    ${engraving}
    <circle cx="420.945" cy="47" r="23.5" stroke="${gold}" fill="#fffdf7"/>
    <defs><path id="${id}" d="M 100 153.6 Q 420.945 74.4 741.89 153.6"/></defs>
    <text fill="${navy}" text-anchor="middle" style="font:45px school,Georgia,serif;letter-spacing:.55px"><textPath href="#${id}" startOffset="50%">Kinshasa Christian School</textPath></text>
    <path d="M271 284H405 M437 284H571" stroke="#c1984a" stroke-width=".55"/>
    <path d="M417 284Q400 274 363 281Q387 289 417 284 M425 284Q442 274 479 281Q455 289 425 284 M421 280l4 4 -4 4 -4 -4Z" fill="#c1984a"/>
  </svg>
  <img class="logo" src="${logo}" alt="KCS">
  <h1>${label}</h1>
  <div class="intro">${esc(n.intro)}</div>
  <div class="name ${script?'script':''} ${long?'long':''}">${esc(name)}</div>
  <div class="identity">${esc(n.identity)}</div>
  <div class="administrative-body"><p>${esc(n.statement)}</p><p>${esc(n.purpose)}</p></div>
  <p class="issued">${esc(n.issued)}</p>
  <div class="bottom">
    ${positioned(0,page.principal,tr('Préfet des études / Signature autorisée','Principal / Authorized signature'))}
    <div class="qr"><img alt="QR" src="${esc(page.qr)}"><span>${tr('Vérification numérique KCS','KCS digital verification')}</span>
      <small>${esc(page.documentId)}<br>SHA-256 · ${esc(page.fingerprint.slice(0,32))}</small></div>
    ${positioned(1,page.headOfSchool,tr('Direction de l’école / Signature officielle','Head of School / Official signature'))}
  </div>
  ${page.authenticated&&page.seal?`<img class="seal ${single?'solo':''}" alt="KCS" src="${esc(page.seal)}">`:''}
  <footer>Macampagne, Ngaliema · Kinshasa · ${tr('République démocratique du Congo','Democratic Republic of Congo')} · www.kinshasachristianschool.org</footer>
  </main>`
}

export async function certificateBook(pages:string[],language:'fr'|'en',title:string){
  const fonts=await certificateFonts()
  // Measure the actual local face before sending a static document to the offline PDF renderer.
  const layout=document.createElement('template')
  layout.innerHTML=pages.join('')
  const style=document.createElement('style')
  style.textContent=fonts
  document.head.append(style)
  try{
    const ctx=document.createElement('canvas').getContext('2d')
    if(ctx){
      await Promise.all(['pen','italic','display'].map(face=>document.fonts.load('40px '+face).catch(()=>[])))
      for(const el of layout.content.querySelectorAll<HTMLElement>('.name,.signature b,.identity')){
        const isName=el.classList.contains('name'),script=el.classList.contains('script')
        const size=isName?(script?42:33):el.matches('b')?10:11.6
        const max=el.matches('b')?200:600
        ctx.font=size+'px '+(script?'pen':isName?'italic':el.matches('b')?'display':'roman')+',Georgia,serif'
        const width=ctx.measureText(el.textContent||'').width
        if(width<=max)el.style.fontSize=size+'pt'
        else if(isName && size*max/width<22 && (el.textContent||'').trim().includes(' ')){
          const words=(el.textContent||'').trim().split(/ +/)
          const splits=words.slice(1).map((_,i)=>[words.slice(0,i+1).join(' '),words.slice(i+1).join(' ')])
          const length=(parts:string[])=>Math.max(...parts.map(v=>ctx.measureText(v).width))
          const best=splits.sort((a,b)=>length(a)-length(b))[0]
          el.style.fontSize=Math.min(21,size*max/length(best))+'pt'
          el.textContent=best.join('\n')
          el.style.whiteSpace='pre'
        }else el.style.fontSize=size*max/width+'pt'
      }
    }
  }finally{style.remove()}
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><title>${esc(title)}</title>
  <style>${fonts}
  @page{size:A4 landscape;margin:0}*{box-sizing:border-box}
  body{margin:0;background:#e5edf1;color:${navy};font-family:roman,Georgia,serif;text-align:center;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .sheet{position:relative;isolation:isolate;width:841pt;height:594pt;margin:16px auto;overflow:hidden;background:#fffdf7;box-shadow:0 12px 45px #102d3c22;break-inside:avoid}
  .sheet+.sheet{break-before:page}.sheet>*{position:absolute;left:50%;transform:translateX(-50%);margin:0}
  .art{inset:0!important;width:100%;height:100%;transform:none!important;z-index:-1}
  .watermark{width:310pt;height:310pt;top:50%;object-fit:contain;opacity:.046;transform:translate(-50%,-50%);z-index:-1}
  .logo{top:26pt;width:42pt;height:42pt;border-radius:50%}
  h1{top:139pt;width:690pt;font:21pt/26pt display,Georgia,serif;letter-spacing:1.45pt}
  .intro,.name,.identity,.administrative-body,.issued{display:flex;flex-direction:column;justify-content:center}
  .intro{top:166pt;width:556pt;height:37pt;text-wrap:balance;font:13pt/16pt italic,Georgia,serif}
  .name{top:201pt;width:625pt;height:56pt;font:33pt/1.08 italic,Georgia,serif;overflow-wrap:anywhere}
  .script{font-family:pen,Georgia,serif;font-size:42pt;top:205pt}
  .long{font-size:21pt;text-wrap:balance}
  .identity{top:260pt;height:17pt;width:600pt;font:11.6pt/1.1 roman,Georgia,serif}
  .administrative-body{width:566pt;top:290pt;height:94pt;font:12.6pt/1.31 roman,Georgia,serif;text-align:justify;text-justify:inter-word}
  .administrative-body p{margin:0}.administrative-body p+p{margin-top:5pt}
  .issued{top:387pt;height:17pt;font:13.3pt/1 italic,Georgia,serif;color:#774b19}
  .bottom{top:421pt;width:642pt;display:grid;grid-template-columns:204pt 234pt 204pt}
  .ink{height:51pt;border-bottom:.68pt solid ${navy};display:grid;place-items:center}
  .ink img{width:166pt;height:44pt;object-fit:contain}
  .signature b{display:block;margin-top:4pt;font:10pt/12pt display,Georgia,serif}
  .signature span{font:10.6pt italic,Georgia,serif}
  .qr img{display:block;width:68pt;height:68pt;margin:auto}
  .qr span{display:block;font:8.2pt/13pt display,Georgia,serif}
  .qr small{display:block;padding-top:1pt;font:6.5pt/10pt Arial,sans-serif}
  .seal.solo{left:162pt;top:423pt;width:80pt;height:80pt}
  .seal{left:calc(50% + 76pt);top:430pt;width:56pt;height:56pt;object-fit:contain}
  footer{top:543pt;font:9pt/12pt roman,Georgia,serif;white-space:nowrap}
  @media print{body{background:#fff}.sheet{margin:0;box-shadow:none}}
  </style></head><body>${layout.innerHTML}</body></html>`
}
