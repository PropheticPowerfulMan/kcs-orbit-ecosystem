import PDFDocument from "pdfkit";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
const logo=()=>readFileSync(resolve(__dirname,'../../assets/kcs-document-logo.jpg'));
export function createFinancialDocument(title:string){return new PDFDocument({size:'A4',margins:{top:100,bottom:62,left:42,right:42},bufferPages:true,info:{Title:title,Author:'Kinshasa Christian School',Creator:'KCS EduPay'}})}
export function finishFinancialDocument(doc:any,title:string,reference:string,language:'fr'|'en'='en'){
 const range=doc.bufferedPageRange(),image=logo();
 for(let index=range.start;index<range.start+range.count;index++){
  doc.switchToPage(index);const bottom=doc.page.margins.bottom;doc.page.margins.bottom=0;const width=doc.page.width,height=doc.page.height;
  doc.save();doc.opacity(.045).image(image,(width-225)/2,(height-225)/2,{width:225,height:225});doc.restore();
  doc.save();doc.lineWidth(2).strokeColor('#c3a86e').moveTo(42,26).lineTo(width-42,26).stroke();doc.image(image,42,36,{width:42,height:42});
  doc.font('Times-Bold').fontSize(17).fillColor('#203c49').text('Kinshasa Christian School',96,39,{lineBreak:false});doc.font('Helvetica').fontSize(7).fillColor('#667c7c').text(language==='fr'?'EDUPAY / ADMINISTRATION FINANCIERE':'EDUPAY / FINANCIAL ADMINISTRATION',96,63,{lineBreak:false});
  doc.lineWidth(.5).strokeColor('#bbcec4').moveTo(42,86).lineTo(width-42,86).stroke();doc.moveTo(42,height-51).lineTo(width-42,height-51).stroke();
  doc.font('Helvetica').fontSize(7).fillColor('#627a7d').text(title,42,height-41,{width:390,lineBreak:false});doc.text(`Page ${index+1} / ${range.count}`,width-125,height-41,{width:83,align:'right',lineBreak:false});doc.text('kinshasachristianschool.org',42,height-29,{lineBreak:false});doc.text(reference,width-230,height-29,{width:188,align:'right',lineBreak:false});doc.restore();doc.page.margins.bottom=bottom;
 }
 doc.end();
}
export function receiptDocument(data:{receiptId:string;schoolName:string;paymentSubjectName:string;parentName:string;students:string[];amount:number;reason:string;date:string}){
 return new Promise<Buffer>((resolve,reject)=>{const doc=createFinancialDocument('Payment receipt'),chunks:Buffer[]=[];doc.on('data',(c:Buffer)=>chunks.push(c));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(chunks)));
 doc.font('Helvetica').fontSize(8).fillColor('#8d784b').text('OFFICIAL PAYMENT RECORD');doc.moveDown(.6);doc.font('Times-Bold').fontSize(27).fillColor('#203c49').text('Payment receipt');doc.moveDown(.4);doc.font('Helvetica').fontSize(10).fillColor('#5c7479').text(data.schoolName);doc.moveDown(1.4);
 doc.roundedRect(42,doc.y,511,66,9).fill('#edf3ed');const top=doc.y;doc.font('Helvetica').fontSize(8).fillColor('#607975').text('AMOUNT RECEIVED',59,top+13);doc.font('Helvetica-Bold').fontSize(25).fillColor('#244c47').text('$ '+Number(data.amount).toFixed(2)+' USD',59,top+30);doc.y=top+85;
 const rows=[['Receipt reference',data.receiptId],['Student account',data.paymentSubjectName],['Parent / guardian',data.parentName],['Learners',data.students.join(', ')||'—'],['Payment purpose',data.reason],['Date',data.date]];
 for(const[label,value]of rows){doc.font('Helvetica-Bold').fontSize(8).fillColor('#607b7b').text(label.toUpperCase());doc.moveDown(.3);doc.font('Helvetica').fontSize(11).fillColor('#203c49').text(value||'—',{width:511});doc.moveDown(1)}
 doc.moveDown();doc.font('Helvetica').fontSize(9).fillColor('#65797a').text('Finance department signature: ____________________');doc.moveDown();doc.text('School stamp: ____________________');finishFinancialDocument(doc,'Payment receipt',data.receiptId)
 })
}
