import React,{useRef,useState,useEffect} from 'react';
import {BASE,useApp,Button,Icon,ErrorState} from './core';
const engine=import.meta.env.VITE_PDF_ENGINE_ID||'legacy';
let library:Promise<any>|undefined,libraryAttempt=0;
function pdfLibrary(){return library??=import(/* @vite-ignore */ BASE+'vendor/pdf.js?v='+engine+'&attempt='+libraryAttempt).catch(error=>{library=undefined;libraryAttempt++;throw error})}
export function warmPdfReader(){void pdfLibrary().catch(()=>{});void fetch(BASE+'vendor/pdf.worker.js?v='+engine,{cache:'force-cache',signal:AbortSignal.timeout(45000)}).then(response=>response.ok?response.arrayBuffer():undefined).catch(()=>{})}
const failure=()=>({message:'The document could not be opened. Retry or download the original PDF.',fr:'Le document n’a pas pu être ouvert. Réessayez ou téléchargez le PDF original.'});
export function PdfReader({source,name,onClose}:any){
 const {t}=useApp(),dialog=useRef<HTMLDialogElement>(null),host=useRef<HTMLDivElement>(null),documentRef=useRef<any>(null);
 const [pdf,setPdf]=useState<any>(null),[surface,setSurface]=useState<HTMLCanvasElement|null>(null),[error,setError]=useState<any>(null),[opening,setOpening]=useState(true),[rendering,setRendering]=useState(false),[retry,setRetry]=useState(0),[printing,setPrinting]=useState(false),[page,setPage]=useState(1),[zoom,setZoom]=useState(1),[width,setWidth]=useState(700),[download,setDownload]=useState('');
 useEffect(()=>{const box=host.current;if(!box)return;const resize=()=>setWidth(Math.min(1100,Math.max(220,box.clientWidth-36)));resize();const observer=new ResizeObserver(resize);observer.observe(box);return()=>observer.disconnect()},[]);
 useEffect(()=>{if(source instanceof Blob){const url=URL.createObjectURL(source);setDownload(url);return()=>URL.revokeObjectURL(url)}const url=new URL(BASE+'api'+source,location.origin);if(String(source).startsWith('/manuals/'))url.searchParams.set('download','true');setDownload(url.href)},[source]);
 useEffect(()=>{
  if(dialog.current&&!dialog.current.open)dialog.current.showModal();
  let active=true,task:any;setPdf(null);setError(null);setOpening(true);setPage(1);setZoom(1);documentRef.current=null;
  const deadline=setTimeout(()=>{if(!active)return;void task?.destroy().catch(()=>{});setError(failure());setOpening(false)},90000);
  async function open(){
   try{
    const lib=await pdfLibrary();if(!active)return;lib.GlobalWorkerOptions.workerSrc=BASE+'vendor/pdf.worker.js?v='+engine;
    const input=source instanceof Blob?{data:new Uint8Array(await source.arrayBuffer())}:{url:BASE+'api'+source,withCredentials:true,disableAutoFetch:true,disableStream:true,rangeChunkSize:65536};
    if(!active)return;task=lib.getDocument({...input,isEvalSupported:false,useWasm:false,useSystemFonts:true,enableXfa:false});
    const document=await task.promise;if(!active)return;documentRef.current=document;setPdf(document);
   }catch{if(active)setError(failure())}
   finally{clearTimeout(deadline);if(active)setOpening(false)}
  }
  void open();return()=>{active=false;documentRef.current=null;clearTimeout(deadline);void task?.destroy().catch(()=>{})};
 },[source,retry]);
 useEffect(()=>{
  if(!pdf||!surface)return;let stopped=false,render:any;setRendering(true);setError(null);surface.dataset.pdfReady='false';
  const deadline=setTimeout(()=>{if(stopped)return;stopped=true;render?.cancel();setError(failure());setRendering(false)},90000);
  void pdf.getPage(page).then(async sheet=>{
   if(stopped||documentRef.current!==pdf)return;
   const original=sheet.getViewport({scale:1}),viewport=sheet.getViewport({scale:width/original.width*zoom});
   const density=Math.min(devicePixelRatio||1,1.5,Math.sqrt(4000000/(viewport.width*viewport.height)));
   surface.width=Math.ceil(viewport.width*density);surface.height=Math.ceil(viewport.height*density);surface.style.width=Math.floor(viewport.width)+'px';surface.style.height=Math.floor(viewport.height)+'px';surface.style.maxWidth='none';
   render=sheet.render({canvasContext:surface.getContext('2d'),viewport,transform:density===1?undefined:[density,0,0,density,0,0]});await render.promise;
   if(!stopped){surface.dataset.pdfReady='true';surface.dataset.pdfPage=String(page)}sheet.cleanup();
  }).catch(reason=>{if(!stopped&&reason?.name!=='RenderingCancelledException')setError(failure())}).finally(()=>{clearTimeout(deadline);if(!stopped)setRendering(false)});
  return()=>{stopped=true;clearTimeout(deadline);render?.cancel()};
 },[pdf,surface,page,zoom,width]);
 const print=async()=>{
  const document=documentRef.current;if(!document||printing)return;setPrinting(true);let iframe:HTMLIFrameElement|undefined;
  try{
   const images:string[]=[],pageStyles:string[]=[];
   for(let n=1;n<=document.numPages;n++){
    if(documentRef.current!==document)return;
    const sheet=await document.getPage(n),natural=sheet.getViewport({scale:1}),viewport=sheet.getViewport({scale:Math.min(2,Math.sqrt(8000000/(natural.width*natural.height)))}),canvas=window.document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await sheet.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    pageStyles.push('@page sheet'+n+'{size:'+natural.width+'pt '+natural.height+'pt;margin:0}');images.push('<img style="page:sheet'+n+'" src="'+canvas.toDataURL('image/png')+'">');canvas.width=0;canvas.height=0;sheet.cleanup();
   }
   if(documentRef.current!==document)return;
   iframe=window.document.createElement('iframe');iframe.style.cssText='position:fixed;width:0;height:0;border:0';iframe.title=t('KCS print document','Document KCS à imprimer');window.document.body.append(iframe);const doc=iframe.contentDocument;if(!doc)throw Error('Print frame unavailable');
   doc.open();doc.write('<!doctype html><title>KCS document</title><style>@page{margin:0}body{margin:0}img{display:block;width:100%;break-after:page}img:last-child{break-after:auto}'+pageStyles.join('')+'</style>'+images.join(''));doc.close();
   await Promise.all(Array.from(doc.images).map(image=>image.decode().catch(()=>{})));iframe.contentWindow?.focus();iframe.contentWindow?.print();const frame=iframe;setTimeout(()=>frame.remove(),60000);
  }catch{iframe?.remove();if(documentRef.current===document)setError({message:'Printing could not be prepared. Retry or download the original PDF.',fr:'L’impression n’a pas pu être préparée. Réessayez ou téléchargez le PDF original.'})}
  finally{if(documentRef.current===document)setPrinting(false)}
 };
 const count=pdf?.numPages||0,move=(n:number)=>setPage(Math.max(1,Math.min(count,n)));
 return <dialog ref={dialog} className="pdf-dialog" onCancel={onClose} onClose={onClose}><div className="pdf-toolbar"><div><Icon name="FileCheck2"/><span><h2>{name}</h2><small>{count||'—'} {t('pages · official KCS document','pages · document officiel KCS')}</small></span></div><div>{download&&<a className="button" href={download} download={name}><Icon name="Download" size={16}/>{t('Download','Télécharger')}</a>}<Button icon="Printer" disabled={printing||opening||rendering||!!error||!count} onClick={print}>{printing?t('Preparing print…','Préparation de l’impression…'):t('Print','Imprimer')}</Button><button className="icon-button" aria-label="Close / Fermer" onClick={onClose}><Icon name="X"/></button></div></div>
 <div className="pdf-navigation" role="group" aria-label={t('PDF reader controls','Commandes du lecteur PDF')}><div><Button icon="ChevronLeft" aria-label={t('Previous page','Page précédente')} disabled={!pdf||page<=1||printing} onClick={()=>move(page-1)}/><label>{t('Page','Page')} <select aria-label={t('Choose a page','Choisir une page')} disabled={!pdf||printing} value={count?page:''} onChange={e=>move(Number(e.target.value))}>{!count&&<option value="">—</option>}{Array.from({length:count},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select><span>/ {count||'—'}</span></label><Button icon="ChevronRight" aria-label={t('Next page','Page suivante')} disabled={!pdf||page>=count||printing} onClick={()=>move(page+1)}/></div><div><Button aria-label={t('Zoom out','Réduire')} disabled={!pdf||zoom<=.75||printing} onClick={()=>setZoom(z=>Math.max(.75,z-.25))}>−</Button><output>{Math.round(zoom*100)}%</output><Button icon="Plus" aria-label={t('Zoom in','Agrandir')} disabled={!pdf||zoom>=2||printing} onClick={()=>setZoom(z=>Math.min(2,z+.25))}/></div></div>
 <div className="pdf-pages pdf-page-area" ref={host}>{(opening||rendering)&&<div className="pdf-opening" role="status"><Icon name="LoaderCircle" className="spin"/>{t('Opening the page…','Ouverture de la page…')}</div>}{error&&<section className="pdf-error"><ErrorState error={error}/><Button icon="RefreshCw" onClick={()=>setRetry(v=>v+1)}>{t('Retry reading','Réessayer la lecture')}</Button></section>}{pdf&&<canvas key={page+'-'+zoom+'-'+width+'-'+retry} ref={setSurface} role="img" aria-label={t('Page ','Page ')+page} data-pdf-page={page}/>}</div></dialog>
}
