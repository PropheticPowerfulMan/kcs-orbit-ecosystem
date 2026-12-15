import {certificateNarrative} from './certificateNarrative.js'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

type Child={firstName:string;middleName?:string|null;lastName:string;gradeApplying:string;studentNumber?:string;dateOfBirth?:string|Date|null;placeOfBirth?:string|null}
type Signature={name:string;image?:string|null}
const dataBuffer=(value?:string|null)=>{if(!value?.startsWith('data:'))return null;try{return Buffer.from(value.split(',')[1]||'','base64')}catch{return null}}

export async function admissionCertificatePdf(input:{applicationNumber:string;academicYear:string;language:'fr'|'en';child:Child;includeAuthentication:boolean;principal?:Signature|null;headOfSchool?:Signature|null;seal?:string|null}){
 const tr=(fr:string,en:string)=>input.language==='fr'?fr:en;const issued=new Date();const name=[input.child.lastName,input.child.middleName,input.child.firstName].filter(Boolean).join(' ')
 const fingerprint=createHash('sha256').update(JSON.stringify({application:input.applicationNumber,name,grade:input.child.gradeApplying,issued:issued.toISOString().slice(0,10)})).digest('hex').toUpperCase();const documentId=`KCS-ADM-${issued.toISOString().slice(0,10).replace(/-/g,'')}-${fingerprint.slice(0,16)}`
 const verifyUrl=`https://kinshasachristianschool.org/admissions/track/${encodeURIComponent(input.applicationNumber)}`;const qr=await QRCode.toBuffer(verifyUrl,{errorCorrectionLevel:'H',width:1024,margin:4})
 const logo=await readFile(join(process.cwd(),'assets','kcs-watermark.jpg')).catch(()=>readFile(join(process.cwd(),'assets','kcs-logo.png')).catch(()=>null));const watermark=logo
 const doc=new PDFDocument({size:'A4',layout:'landscape',margin:0,info:{Title:documentId,Author:'Kinshasa Christian School',Subject:'Official admission certificate'}});const chunks:Buffer[]=[];doc.on('data',(chunk)=>chunks.push(chunk));const done=new Promise<Buffer>((resolve,reject)=>{doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject)})
 const W=doc.page.width,H=doc.page.height;doc.rect(0,0,W,H).fill('#FFFFFF');doc.lineWidth(2).strokeColor('#183D54').rect(24,24,W-48,H-48).stroke();doc.lineWidth(1).strokeColor('#C5A35D').rect(34,34,W-68,H-68).stroke()
 if(watermark)doc.save().opacity(.06).image(watermark,W/2-140,H/2-140,{fit:[280,280]}).restore();if(logo)doc.image(logo,W/2-95,38,{fit:[190,68],align:'center'})
 doc.fillColor('#B07E0A').font('Helvetica-Bold').fontSize(8).text(`KINSHASA CHRISTIAN SCHOOL · ${input.academicYear}`,0,110,{width:W,align:'center',characterSpacing:1.5});doc.fillColor('#173D54').font('Helvetica-Bold').fontSize(25).text(tr("CERTIFICAT OFFICIEL D'ADMISSION",'OFFICIAL CERTIFICATE OF ADMISSION'),55,132,{width:W-110,align:'center'});doc.strokeColor('#C5A35D').lineWidth(2).moveTo(190,168).lineTo(W-190,168).stroke()
 const narrative=certificateNarrative({documentType:'admission',language:input.language,studentName:name,studentNumber:input.child.studentNumber||input.applicationNumber,grade:input.child.gradeApplying,academicYear:input.academicYear,dateOfBirth:input.child.dateOfBirth,placeOfBirth:input.child.placeOfBirth,signatoryName:input.principal?.name,issuedAt:issued});
 const paragraphs=[narrative.intro,narrative.identity,narrative.statement,narrative.purpose,narrative.issued].filter(Boolean);let f=11;const needed=()=>paragraphs.reduce((h,t)=>h+doc.font('Helvetica').fontSize(f).heightOfString(t,{width:W-160,lineGap:3})+8,0)+34;while(f>9.25&&needed()>190)f-=.25;let y=187;const paragraph=(t:string)=>{doc.font('Helvetica').fontSize(f).fillColor('#354F68');const h=doc.heightOfString(t,{width:W-160,lineGap:3});doc.text(t,80,y,{width:W-160,lineGap:3,align:'justify'});y+=h+8};paragraph(narrative.intro);doc.font('Helvetica-Bold').fontSize(name.length>48?17:20).fillColor('#173D54').text(name,80,y,{width:W-160,align:'center'});y=doc.y+10;for(const text of paragraphs.slice(1))paragraph(text);

 doc.image(qr,W/2-34,421,{fit:[68,68]});doc.fontSize(6).fillColor('#52677D').text(`QR ISO/IEC 18004 · ECC H\n${documentId}\nSHA-256 ${fingerprint.slice(0,32)}`,W/2-105,494,{width:210,align:'center'});
 const drawSig=(x:number,s?:Signature|null,label='')=>{const image=input.includeAuthentication?dataBuffer(s?.image):null;if(image)try{doc.image(image,x+25,435,{fit:[120,38],align:'center'})}catch{}doc.strokeColor('#42627D').moveTo(x,475).lineTo(x+170,475).stroke();doc.font('Helvetica-Bold').fontSize(8).fillColor('#173D54').text(s?.name||'',x,480,{width:170,align:'center'});doc.font('Helvetica').fontSize(7).fillColor('#52677D').text(label,x,492,{width:170,align:'center'})};drawSig(90,input.principal,tr('Préfet des études','Principal'));drawSig(W-260,input.headOfSchool,tr("Direction de l’école",'Head of School'));
 const seal=input.includeAuthentication?dataBuffer(input.seal):null;if(seal)try{doc.image(seal,W-112,505,{fit:[50,50]})}catch{}
 doc.fontSize(6).fillColor('#688098').text(documentId,W-250,45,{width:190,align:'right'});doc.font('Helvetica').fontSize(7).fillColor('#688098').text('www.kinshasachristianschool.org',65,H-34,{width:W-130,align:'center'});doc.end();return {buffer:await done,documentId,fingerprint}
}
