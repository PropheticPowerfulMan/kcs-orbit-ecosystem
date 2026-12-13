import React,{useRef,useState,useEffect} from 'react';
import {api,BASE,useApp,Button,Icon,Busy,ErrorState} from './core';
let library:Promise<any>|undefined;
function pdfLibrary(){return library??=import(/* @vite-ignore */ BASE+'vendor/pdf.js').catch(error=>{library=undefined;throw error})}
export function PdfReader({source,name,onClose}:any){
 const {t}=useApp(),dialog=useRef<HTMLDialogElement>(null),pages=useRef<HTMLDivElement>(null),saved=useRef<Blob|null>(null),documentRef=useRef<any>(null);
 const [blob,setBlob]=useState<Blob|null>(null),[error,setError]=useState<any>(null),[count,setCount]=useState(0),[rendered,setRendered]=useState(0),[loading,setLoading]=useState(true),[rendering,setRendering]=useState(true),[url,setUrl]=useState(''),[retry,setRetry]=useState(0),[printing,setPrinting]=useState(false);
 useEffect(()=>{saved.current=null;setBlob(null);setUrl('')},[source]);
 useEffect(()=>{
  const element=dialog.current;if(element&&!element.open)element.showModal();
  let active=true,pdf:any,task:any;const work:any[]=[],canvases:HTMLCanvasElement[]=[],controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),90000);
  setError(null);setCount(0);setRendered(0);setLoading(true);setRendering(true);
  async function load(){
   try{
    const bytes=saved.current||(source instanceof Blob?source:await api(source,{binary:true,signal:controller.signal}));
    if(!active)return;saved.current=bytes;setBlob(bytes);const lib=await pdfLibrary();
    if(!active)return;lib.GlobalWorkerOptions.workerSrc=BASE+'vendor/pdf.worker.js';
    task=lib.getDocument({data:new Uint8Array(await bytes.arrayBuffer()),isEvalSupported:false,useWasm:false,useSystemFonts:true,enableXfa:false});
    pdf=await task.promise;if(!active)return;documentRef.current=pdf;setCount(pdf.numPages);
    for(let n=1;n<=pdf.numPages&&active;n++){
     const page=await pdf.getPage(n);if(!active)break;
     const original=page.getViewport({scale:1}),width=Math.min(1250,Math.max(360,(pages.current?.clientWidth||innerWidth)-36))*Math.min(devicePixelRatio||1,1.5);
     const scale=Math.min(width/original.width,Math.sqrt(2000000/(original.width*original.height))),viewport=page.getViewport({scale}),canvas=document.createElement('canvas');
     canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.setAttribute('aria-label',t('Page ','Page ')+n);canvas.style.aspectRatio=original.width+'/'+original.height;
     canvases.push(canvas);pages.current?.append(canvas);
     const render=page.render({canvasContext:canvas.getContext('2d'),viewport});work.push(render);await render.promise;
     page.cleanup();if(!active)break;setRendered(n);if(n===1)setLoading(false);
     await new Promise<void>(resolve=>setTimeout(resolve,0));
    }
    if(active)setRendering(false);
   }catch(e){if(active){setError(e);setLoading(false);setRendering(false)}}
   finally{clearTimeout(deadline)}
  }
  void load();
  return()=>{active=false;documentRef.current=null;clearTimeout(deadline);controller.abort();work.forEach(render=>render.cancel());canvases.forEach(c=>{c.remove();c.width=0;c.height=0});void(task?.destroy()||pdf?.destroy())};
 },[source,retry]);
 useEffect(()=>{if(!blob)return;const value=URL.createObjectURL(blob);setUrl(value);return()=>URL.revokeObjectURL(value)},[blob]);
 const print=async()=>{
  const pdf=documentRef.current;if(!pdf||printing)return;setPrinting(true);let iframe:HTMLIFrameElement|undefined;
  try{
   const images:string[]=[];
   // Printing keeps a fixed resolution even when the on-screen mobile preview is small.
   for(let n=1;n<=pdf.numPages;n++){
    if(documentRef.current!==pdf)return;
    const page=await pdf.getPage(n),viewport=page.getViewport({scale:2}),canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    images.push('<img class="'+(viewport.width>viewport.height?'landscape':'portrait')+'" src="'+canvas.toDataURL('image/png')+'">');canvas.width=0;canvas.height=0;page.cleanup();
   }
   if(documentRef.current!==pdf)return;
   iframe=document.createElement('iframe');iframe.style.cssText='position:fixed;width:0;height:0;border:0';iframe.title=t('KCS print document','Document KCS à imprimer');document.body.append(iframe);
   const doc=iframe.contentDocument;if(!doc)throw Error('Print frame unavailable');
   doc.open();doc.write('<!doctype html><title>KCS document</title><style>@page{margin:0}@page portrait{size:A4 portrait}@page landscape{size:A4 landscape}body{margin:0}img{display:block;width:100%;break-after:page}img.portrait{page:portrait}img.landscape{page:landscape}img:last-child{break-after:auto}</style>'+images.join(''));doc.close();
   await Promise.all(Array.from(doc.images).map(image=>image.decode().catch(()=>{})));
   iframe.contentWindow?.focus();iframe.contentWindow?.print();const frame=iframe;setTimeout(()=>frame.remove(),60000);
  }catch{iframe?.remove();if(documentRef.current===pdf)setError({message:'Printing could not be prepared. Retry or download the original PDF.',fr:'L’impression n’a pas pu être préparée. Réessayez ou téléchargez le PDF original.'})}
  finally{if(documentRef.current===pdf)setPrinting(false)}
 };

 return <dialog ref={dialog} className="pdf-dialog" onCancel={onClose} onClose={onClose}><div className="pdf-toolbar"><div><Icon name="FileCheck2"/><span><h2>{name}</h2><small>{count||'—'} {t('pages · official KCS document','pages · document officiel KCS')}{rendering&&count>0?' · '+rendered+'/'+count:''}</small></span></div><div>{url&&<a className="button" href={url} download={name}><Icon name="Download" size={16}/>{t('Download','Télécharger')}</a>}<Button icon="Printer" disabled={printing||rendering||loading||!!error||!count} onClick={print}>{printing?t('Preparing print…','Préparation de l’impression…'):t('Print','Imprimer')}</Button><button className="icon-button" aria-label="Close / Fermer" onClick={onClose}><Icon name="X"/></button></div></div><div className="pdf-pages" ref={pages}>{loading&&<Busy/>}{error&&<section className="pdf-error"><ErrorState error={error}/><Button icon="RefreshCw" onClick={()=>setRetry(v=>v+1)}>{t('Retry reading','Réessayer la lecture')}</Button>{url&&<a className="button" href={url} download={name}>{t('Download the document','Télécharger le document')}</a>}</section>}</div></dialog>
}
