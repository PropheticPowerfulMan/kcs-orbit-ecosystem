import {signerTitle,certificateSignerName} from './certificateNarrative.js'
import PDFDocument from 'pdfkit'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {frame, gold, gilt, navy} from './certificateFrame.js'
import type {SchoolAwardKind} from './schoolAwards.js'

type Signature = {name:string;image?:string|null}
type CertificateArt = {
  title:string; name:string; language:'fr'|'en'; kind?:SchoolAwardKind
  narrative:{intro:string;identity:string;statement:string;purpose:string;issued:string}
  qr:Buffer; documentId:string; fingerprint:string; includeAuthentication:boolean
  signers?:(Signature & {role:string})[]; principal?:Signature|null; headOfSchool?:Signature|null; seal?:string|null
}
const palette:Record<SchoolAwardKind,string>={
  high_school_honors:'#193766', high_school_high_honors:'#591e3b', academic_excellence_diploma:'#17433c',
  diploma:'#123949', graduation:'#3a305b', bookworm:'#184c41', honor_roll:'#65283b',
  best_shining_student:'#20365b', christlike:'#482f53', kcs_spirit:'#10445d',
  most_improved_student:'#164942', most_involved_parent:'#653542',
}
const fonts={
  school:'unifrakturmaguntia-latin-400-normal', pen:'great-vibes-latin-400-normal',
  roman:'eb-garamond-latin-500-normal', display:'eb-garamond-latin-600-normal',
  italic:'eb-garamond-latin-500-italic',
}
let resources:ReturnType<typeof loadAssets>|undefined
async function loadAssets(){
  const root=join(process.cwd(),'assets')
  const logo=await readFile(join(root,'calendar-kcs.png'))
  const faces=await Promise.all(Object.entries(fonts).map(async ([key,file])=>
    [key,await readFile(join(root,'certificates',file+'.woff'))] as const))
  return {logo,faces}
}

// Coordinates are in points. The verification mark keeps its original 68 pt quiet zone.
export async function renderCertificate(input:CertificateArt){
  const {logo,faces}=await (resources??=loadAssets().catch(error=>{resources=undefined;throw error}))
  const {title,name,narrative:n,kind}=input
  const ink=kind?palette[kind]:navy
  const tr=(fr:string,en:string)=>input.language==='fr'?fr:en
  const doc=new PDFDocument({size:'A4',layout:'landscape',margin:0,info:{Title:title,Author:'Kinshasa Christian School'}})
  const c=doc.page.width/2
  const chunks:Buffer[]=[]
  doc.on('data',chunk=>chunks.push(chunk))
  const done=new Promise<Buffer>((resolve,reject)=>{
    doc.on('end',()=>resolve(Buffer.concat(chunks)))
    doc.on('error',reject)
  })
  for(const [key,data]of faces)doc.registerFont(key,data)
  doc.rect(0,0,doc.page.width,doc.page.height).fill('#fffdf7')
  doc.save().opacity(.046).image(logo,c-155,doc.page.height/2-155,{width:310,height:310}).restore()
  for(const p of frame(ink)){
    doc.save().transform(...p.matrix as [number,number,number,number,number,number]).path(p.d)
    if(p.fill)doc.fill(p.fill)
    else doc.lineWidth(p.line).stroke(p.stroke!)
    doc.restore()
  }
  const rule=(left:number,right:number,y:number,col=gilt,weight=.65)=>{
    doc.lineWidth(weight).moveTo(left,y).lineTo(right,y).stroke(col)
  }
  const centered=(v:string,y:number,font:string,size:number,max:number,color=ink,x=c,spacing=0)=>{
    if(!v)return
    doc.font(font).fontSize(size)
    const length=()=>doc.widthOfString(v,{characterSpacing:spacing})
    if(length()>max)doc.fontSize(size*(max-spacing*v.length)/(length()-spacing*v.length))
    doc.fillColor(color).text(v,x-length()/2,y,{baseline:'alphabetic',lineBreak:false,characterSpacing:spacing})
  }
  // An independent tangent for each letter keeps the engraved heading sharp on paper.
  const school='Kinshasa Christian School',tracking=.55
  doc.font('school').fontSize(45)
  const letters=Array.from(school).map(letter=>({letter,w:doc.widthOfString(letter)}))
  let cursor=-letters.reduce((sum,l)=>sum+l.w+tracking,0)/2
  for(const {letter,w} of letters){
    const x=cursor+w/2
    if(letter!==' ')doc.save().translate(c+x,114+x*x/2600)
      .rotate(Math.atan(x/1300)*180/Math.PI).fillColor(ink)
      .text(letter,-w/2,0,{baseline:'alphabetic',lineBreak:false}).restore()
    cursor+=w+tracking
  }
  doc.circle(c,47,23.5).fillAndStroke('#fffdf7',gold)
  doc.image(logo,c-21,26,{width:42,height:42})
  const divider=(y:number)=>{
    for(const sign of [1,-1]){
      doc.save().translate(c,y).scale(sign,1)
      rule(18,144,0,gilt,.45)
      doc.moveTo(4,0).bezierCurveTo(26,-14,41,8,58,-3).bezierCurveTo(40,13,21,-8,4,0).fill(gilt)
      doc.circle(149,0,1.2).fill(gold)
      doc.restore()
    }
    doc.save().translate(c,y).rotate(45).rect(-2.3,-2.3,4.6,4.6).fill(gold).restore()
  }
  const paragraph=(text:string,y:number,font:string,size:number,width:number,align:'center'|'justify',maxH:number,color=ink)=>{
    const o={width,align,lineGap:0}
    doc.font(font).fontSize(size)
    while(size>8 && doc.heightOfString(text,o)>maxH)doc.fontSize(size-=.25)
    const h=doc.heightOfString(text,o)
    if(h>maxH+1)throw new Error('Certificate text exceeds its printable area')
    doc.fillColor(color).text(text,c-width/2,y+(maxH-h)/2,o)
  }
  const nameFace=/[a-zà-öø-ÿ]/.test(name)&&name!==name.toLocaleUpperCase()?'pen':'italic'
  const nameLine=(y:number)=>{
    const max=622, size=nameFace==='pen'?(kind?50:42):34
    doc.font(nameFace).fontSize(size)
    if(doc.widthOfString(name)<=max*size/22 || !name.includes(' ')){
      centered(name,y,nameFace,size,max)
      return
    }
    // Prefer two balanced lines at word boundaries. Never split a hyphenated surname.
    const cuts=Array.from(name.matchAll(/ +/g),m=>m.index!).filter(i=>i>0&&i<name.length-1)
    const length=(i:number)=>Math.max(doc.widthOfString(name.slice(0,i)),doc.widthOfString(name.slice(i+1)))
    const mid=cuts.sort((a,b)=>length(a)-length(b))[0]
    if(!mid){centered(name,y,nameFace,size,max);return}
    const small=Math.min(22,size*max/length(mid))
    centered(name.slice(0,mid),y-23,nameFace,small,max)
    centered(name.slice(mid+1),y+4,nameFace,small,max)
  }
  const honors=kind==='high_school_honors'||kind==='high_school_high_honors'
  const diploma=honors||kind==='diploma'||kind==='academic_excellence_diploma'
  if(diploma){
    // Engraved laurel branches, mirrored around the recipient. Keep the central text area clear.
    for(const side of [1,-1]){
      doc.save().translate(c,326).scale(side,1)
      doc.moveTo(291,44).bezierCurveTo(338,25,354,-19,337,-69).lineWidth(.9).stroke(gold)
      for(let i=0;i<13;i++){
        const t=i/12, x=298+46*Math.sin(t*1.84), y=40-100*t
        doc.save().translate(x,y).rotate(43-64*t)
        doc.path('M0 0C-12 -5 -4 -12 -10 -18C-2 -15 2 -6 0 0Z').fill(i%2?gilt:gold)
        doc.path('M2 -2C1 -11 14 -10 14 -20C17 -9 9 -5 2 -2Z').fill(i%2?gold:gilt)
        doc.restore()
      }
      doc.restore()
    }
  }
  if(kind){
    centered(n.intro,165,'italic',15.5,620)
    nameLine(225)
    divider(249)
    paragraph(n.statement,255,'roman',14.3,560,'center',54)
    if(honors){
      centered(tr('DIPLÔME DE FIN D’ÉTUDES SECONDAIRES','HIGH SCHOOL DIPLOMA'),329,'display',23,554,ink,c,1.3)
      const high=kind==='high_school_high_honors'
      const distinction=high?tr('AVEC GRANDE DISTINCTION','WITH HIGH HONORS'):tr('AVEC MENTION','WITH HONORS')
      rule(c-207,c-116,347,gilt);rule(c+116,c+207,347,gilt)
      centered(distinction,351,'display',12.4,216,'#875514',c,1.1)
    }else centered(title,343,'display',24.5,diploma?552:628,ink,c,1.45)
    centered([n.identity,n.purpose].filter(Boolean).join('   ·   '),373,'roman',12.7,620)
  }else{
    centered(title,159,'display',21,598,ink,c,1.45)
    paragraph(n.intro,166,'italic',13.0,494,'center',36)
    nameLine(244)
    if(n.identity)centered(n.identity,272,'roman',11.9,580)
    divider(n.identity?284:274)
    const start=n.identity?290:281
    const opts={width:566,align:'justify' as const,lineGap:.65}
    let size=13
    doc.font('roman').fontSize(size)
    const measure=()=>doc.heightOfString(n.statement,opts)+doc.heightOfString(n.purpose,opts)+5
    while(size>8.5 && measure()>384-start)doc.fontSize(size-=.2)
    if(measure()>385-start)throw new Error('Certificate statement exceeds its printable area')
    const y=start+(384-start-measure())/2
    doc.fillColor(ink).text(n.statement,c-283,y,opts)
    doc.text(n.purpose,c-283,doc.y+5,opts)
  }
  centered(n.issued,401,'italic',13.3,590,'#774b19')
  const image=(value:string|null|undefined,x:number,y:number,w:number,h:number)=>{
    if(!input.includeAuthentication||!value?.startsWith('data:image/'))return
    try{
      doc.image(Buffer.from(value.split(',')[1],'base64'),x,y,{fit:[w,h],align:'center',valign:'center'})
    }catch{/* A missing optional signature must not alter the recipient or the QR. */}
  }
  const signature=(s:Signature|null|undefined,x:number,label:string)=>{
    image(s?.image,x-83,424,166,44)
    rule(x-102,x+102,472,ink,.68)
    const printed=certificateSignerName(s?.name,input.language)
    centered(printed,486,'display',10.4,206,ink,x)
    if(printed!==label)centered(label,501,'italic',10.6,211,ink,x)
  }
  if(input.signers?.length){
    const single=input.signers.length===1
    input.signers.forEach((entry,i)=>signature(entry,single||i===1?2*c-202:202,signerTitle(entry.role,input.language)))
    if(single)image(input.seal,162,423,80,80)
    else image(input.seal,c+48,430,56,56)
  }else{
    signature(input.principal,202,tr('Préfet des études / Signature autorisée','Principal / Authorized signature'))
    signature(input.headOfSchool,2*c-202,tr('Direction de l’école / Signature officielle','Head of School / Official signature'))
    image(input.seal,c+48,430,56,56)
  }
  doc.image(input.qr,c-34,421,{width:68,height:68})
  centered(tr('Vérification numérique KCS','KCS digital verification'),499,'display',8.2,180)
  centered(input.documentId,512,'Helvetica',6.8,260)
  centered('SHA-256 · '+input.fingerprint.slice(0,32),522,'Helvetica',6.4,260)
  centered('Macampagne, Ngaliema · Kinshasa · '+tr('République démocratique du Congo','Democratic Republic of Congo')+' · www.kinshasachristianschool.org',552,'roman',9,609)
  doc.end()
  return done
}
