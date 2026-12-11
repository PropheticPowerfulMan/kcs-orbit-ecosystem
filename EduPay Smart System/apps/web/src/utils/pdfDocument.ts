import {documentLogo,preparePrintHtml,waitForDocument} from "./documentTheme";
type PdfRenderOptions={filename:string;backgroundColor?:string;scale?:number;width?:number;height?:number;windowWidth?:number;windowHeight?:number};
let modules:Promise<{canvas:typeof import('html2canvas').default;Pdf:typeof import('jspdf').jsPDF}>|null=null;
function load(){return modules??=(Promise.all([import('html2canvas'),import('jspdf')]).then(([a,b])=>({canvas:a.default,Pdf:b.jsPDF})).catch(e=>{modules=null;throw e}))}
export function pageSegments(height:number,pageHeight:number|((start:number)=>number),blocks:Array<[number,number]>){
 const pages:Array<[number,number]>=[];let start=0;
 while(start<height-.5){const limit=typeof pageHeight==='number'?pageHeight:pageHeight(start);let end=Math.min(height,start+limit);if(end<height){const crossing=blocks.filter(([a,b])=>a<end&&b>end&&b-a<limit&&a>start+limit*.35);if(crossing.length)end=Math.min(...crossing.map(([a])=>a));}if(end<=start)throw Error('Invalid PDF page boundary');pages.push([start,end]);start=end}
 return pages;
}
async function logoData(){const image=new Image();image.src=documentLogo();await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('School logo unavailable'))});const c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;c.getContext('2d')!.drawImage(image,0,0);return c.toDataURL('image/jpeg',.97)}
export async function downloadHtmlPdf(html:string,options:PdfRenderOptions){
 const frame=document.createElement('iframe');frame.style.cssText='position:fixed;left:-12000px;top:0;width:840px;height:1000px;border:0;pointer-events:none';frame.setAttribute('aria-hidden','true');
 try{
  await new Promise<void>((resolve,reject)=>{frame.onload=()=>resolve();frame.onerror=()=>reject(Error('Document unavailable'));frame.srcdoc=preparePrintHtml(html);document.body.appendChild(frame)});
  const doc=frame.contentDocument;if(!doc)throw Error('Document unavailable');await waitForDocument(doc);
  const content=doc.querySelector('.kcs-document-content')as HTMLElement;content.style.width='730px';content.style.maxWidth='730px';
  const [{canvas:render,Pdf},logo]=await Promise.all([load(),logoData()]);const pdf=new Pdf({orientation:'portrait',unit:'mm',format:'a4',compress:true});
  const box=content.getBoundingClientRect(),width=content.scrollWidth,height=Math.max(content.scrollHeight,Math.ceil(box.height)),printWidth=184,ratio=printWidth/width;
  pdf.setFontSize(6.5);
  const notes=doc.querySelector('.kcs-document-footer span')?.textContent||'',noteLines=pdf.splitTextToSize(notes,184) as string[],printHeight=Math.min(240,246-noteLines.length*2.3);
  const headingAt=(start:number)=>start>0?Array.from(content.querySelectorAll('table')).find(table=>{const r=table.getBoundingClientRect(),head=table.querySelector('thead');return head&&r.top-box.top<start&&r.bottom-box.top>start&&head.getBoundingClientRect().bottom-box.top<=start})?.querySelector('thead'):undefined;
  const blocks=Array.from(content.querySelectorAll('tr,p,h1,h2,h3,.card,.signature-box,thead')).map(n=>{const r=n.getBoundingClientRect();return[Math.max(0,r.top-box.top),r.bottom-box.top]as[number,number]});
  const segments=pageSegments(height,start=>{const head=headingAt(start),extra=head?Math.min(10,head.getBoundingClientRect().height*ratio):0;return(printHeight-extra)/ratio},blocks),title=doc.title||'KCS EduPay',fr=doc.documentElement.lang.startsWith('fr');
  for(let i=0;i<segments.length;i++){
   if(i)pdf.addPage();const[start,end]=segments[i];
   let contentTop=31;
   const head=headingAt(start);if(head){const h=head.getBoundingClientRect().height;if(h*ratio<=10){const heading=await render(head as HTMLElement,{scale:options.scale??2,useCORS:true,backgroundColor:'#ffffff',width,height:Math.ceil(h),y:0,windowWidth:840,logging:false});pdf.addImage(heading.toDataURL('image/jpeg',.94),'JPEG',13,contentTop,printWidth,h*ratio,undefined,'FAST');contentTop+=h*ratio;heading.width=heading.height=1}}
   const canvas=await render(content,{scale:options.scale??2,useCORS:true,backgroundColor:'#ffffff',width,height:Math.ceil(end-start),y:start,windowWidth:840,windowHeight:1000,logging:false});
   pdf.addImage(canvas.toDataURL('image/jpeg',.94),'JPEG',13,contentTop,printWidth,(end-start)*ratio,undefined,'FAST');canvas.width=canvas.height=1;
   pdf.saveGraphicsState();pdf.setGState(pdf.GState({opacity:.045}));pdf.addImage(logo,'JPEG',66,109.5,78,78);pdf.restoreGraphicsState();
   pdf.setDrawColor('#c2a76f');pdf.setLineWidth(.9);pdf.line(13,10,197,10);pdf.addImage(logo,'JPEG',13,13,13,13);
   pdf.setFont('times','bold');pdf.setTextColor('#203c49');pdf.setFontSize(15);pdf.text('Kinshasa Christian School',30,18.5);pdf.setFont('helvetica','normal');pdf.setFontSize(7);pdf.setTextColor('#657d7c');pdf.text('EDUPAY  /  '+(fr?'ADMINISTRATION FINANCIERE':'FINANCIAL ADMINISTRATION'),30,23.5);
   pdf.setDrawColor('#bfcec6');pdf.setLineWidth(.25);pdf.line(13,28,197,28);pdf.line(13,279,197,279);
   pdf.setFontSize(6.5);pdf.setTextColor('#627b7d');pdf.text(noteLines,13,277-noteLines.length*2.3);pdf.setFontSize(7);pdf.text(pdf.splitTextToSize(title,125)[0],13,284);pdf.text(`${fr?'Page':'Page'} ${i+1} / ${segments.length}`,197,284,{align:'right'});pdf.text('kinshasachristianschool.org',13,289);pdf.text('KCS / EduPay',197,289,{align:'right'});
  }
  pdf.save(options.filename);
 }finally{frame.remove()}
}
// Kept for callers outside the financial report templates.
export async function exportElementToPdf(element:HTMLElement,options:PdfRenderOptions){const styles=Array.from(element.ownerDocument.querySelectorAll('style,link[rel=stylesheet]')).map(n=>n.outerHTML).join('');return downloadHtmlPdf('<!doctype html><html><head><meta charset="utf-8"><title>KCS EduPay</title>'+styles+'</head><body>'+element.outerHTML+'</body></html>',options)}
