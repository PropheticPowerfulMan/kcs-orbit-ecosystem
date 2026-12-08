import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Film,Play,Download,Upload,Pause,RefreshCw,X,ShieldCheck,CheckCircle2} from 'lucide-react'
import {api} from '@/services/api'
import {useAuthStore} from '@/store/authStore'
import {useUIStore} from '@/store/uiStore'
import './learningResources.css'
type Resource={id:string;name:string;mime:string}
type Block={offset:number;bytes:number;sha256:string}
type UploadState={id:string;offset:number;totalBytes:number;chunkBytes:number;chunks:Block[];complete:boolean}
const isVideo=(r:Resource)=>r.mime==='video/mp4'||r.mime==='video/webm'
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes)).map(v=>v.toString(16).padStart(2,'0')).join('')
async function digest(bytes:ArrayBuffer){return hex(await crypto.subtle.digest('SHA-256',bytes))}
function trustedUrl(value:string){const url=new URL(value,location.origin);if(url.origin!==location.origin||!url.pathname.includes('/learning/resource-media/'))throw Error('Video access could not be verified');return url.href}
function localMessage(error:any,fr:boolean){
 const status=error?.response?.status,text=String(error?.response?.data?.message||error?.message||'')
 if(text.includes('ACADEMIC_PERIOD_CLOSED'))return fr?'Cette période est protégée. Demandez une dérogation au SuperAdmin avant de publier la vidéo.':'This period is protected. Ask SuperAdmin for correction access before publishing the video.'
 if(status===403)return fr?'Votre compte n’est plus autorisé pour cette opération.':'Your account is no longer authorized for this action.'
 if(status>=500||!status)return fr?'Le serveur n’a pas confirmé l’opération. Les blocs déjà reçus peuvent être repris.':'The server did not confirm the action. Already received blocks can be resumed.'
 const parts=text.split(' / ');return(fr?parts[1]:parts[0])||parts[0]||(fr?'Veuillez réessayer.':'Please retry.')
}
async function videoUrl(id:string,mode:'view'|'download',language:string){const r=await api.post('/learning/resources/'+id+'/playback',{mode},{headers:{'x-silent-feedback':'true','x-ui-language':language}});return trustedUrl(r.data.data.url)}
function nativeDownload(url:string,name:string){const a=document.createElement('a');a.href=url;a.download=name;a.rel='noreferrer';document.body.append(a);a.click();a.remove()}
function VideoPlayer({resource,onClose}:{resource:Resource;onClose:()=>void}){
 const language=useUIStore(s=>s.language),fr=language==='fr',tr=(a:string,b:string)=>fr?a:b
 const [url,setUrl]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0),[downloading,setDownloading]=useState(false)
 const video=useRef<HTMLVideoElement>(null),position=useRef(0),renewed=useRef(false)
 useEffect(()=>{let active=true;setLoading(true);setError('');void videoUrl(resource.id,'view',language).then(value=>{if(active)setUrl(value)}).catch(e=>{if(active)setError(localMessage(e,fr))}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[resource.id,attempt,language])
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';const close=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',close);return()=>{document.body.style.overflow=overflow;window.removeEventListener('keydown',close);video.current?.pause();previous?.focus()}},[])
 return createPortal(<div className="dl-video-overlay"><section data-nexus-dialog-preserve role="dialog" aria-modal="true" aria-label={tr('Lire la vidéo pédagogique','Watch the learning video')} className="dl-video-dialog"><header><span className="dl-video-emblem"><Film size={24}/></span><div><small>KCS · {tr('RESSOURCE PROTÉGÉE','PROTECTED LEARNING RESOURCE')}</small><h2 data-no-translate>{resource.name}</h2></div><button type="button" data-kcs-no-processing="true" aria-label={tr('Fermer le lecteur vidéo','Close video player')} onClick={onClose}><X size={20}/></button></header><div className="dl-video-stage">{loading?<p role="status"><RefreshCw size={20} className="animate-spin"/>{tr('Préparation de l’accès sécurisé…','Preparing secure access…')}</p>:url?<video ref={video} src={url} controls playsInline preload="metadata" onTimeUpdate={e=>{position.current=e.currentTarget.currentTime}} onLoadedMetadata={e=>{if(position.current)e.currentTarget.currentTime=Math.min(position.current,Math.max(0,e.currentTarget.duration-.1))}} onError={()=>{if(!renewed.current){renewed.current=true;setAttempt(n=>n+1)}else setError(tr('Cette vidéo ne peut pas être lue actuellement. Réessayez ou téléchargez-la. Un fichier MP4 H.264 ou WebM est recommandé.','This video cannot be played right now. Retry or download it. Use H.264 MP4 or WebM for browser playback.'))}}/>:null}</div>{error&&<div className="dl-resource-error" role="alert">{error}<button type="button" data-kcs-no-processing="true" onClick={()=>{renewed.current=false;setAttempt(n=>n+1)}}><RefreshCw size={15}/>{tr('Réessayer','Retry')}</button></div>}<footer><p><ShieldCheck size={15}/>{tr('Lecture protégée · avance rapide et volume dans le lecteur','Protected playback · seek and volume controls in the player')}</p><button type="button" disabled={downloading} data-kcs-no-processing="true" onClick={()=>{setDownloading(true);void videoUrl(resource.id,'download',language).then(url=>nativeDownload(url,resource.name)).catch(e=>setError(localMessage(e,fr))).finally(()=>setDownloading(false))}}><Download size={16}/>{tr('Télécharger la vidéo','Download video')}</button></footer></section></div>,document.body)
}
function VideoUploader({lessonId,onUploaded,defaultOpen=false}:{lessonId:string;onUploaded:()=>void;defaultOpen?:boolean}){
 const language=useUIStore(s=>s.language),fr=language==='fr',tr=(a:string,b:string)=>fr?a:b,userId=useAuthStore(s=>s.user?.id||'')
 const [file,setFile]=useState<File|null>(null),[phase,setPhase]=useState('idle'),[progress,setProgress]=useState(0),[error,setError]=useState(''),[saved,setSaved]=useState(''),[expanded,setExpanded]=useState(defaultOpen)
 const input=useRef<HTMLInputElement>(null),controller=useRef<AbortController|null>(null),paused=useRef(false),alive=useRef(true),pending=useRef(false),memory=useRef<{fingerprint:string;id:string}|null>(null)
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;paused.current=true;controller.current?.abort()}},[])
 const key='kcs-video-upload:'+userId+':'+lessonId
 const remember=(fingerprint:string,id:string)=>{memory.current={fingerprint,id};try{localStorage.setItem(key,JSON.stringify({fingerprint,id}))}catch{/* Online upload remains available when device storage is blocked. */}}
 const clear=()=>{memory.current=null;try{localStorage.removeItem(key)}catch{}}
 const run=async()=>{
  if(!file||pending.current)return
  pending.current=true;paused.current=false;setError('');setSaved('');setPhase('checking');controller.current=new AbortController()
  const signal=controller.current.signal,headers={'x-silent-feedback':'true','x-ui-language':language}
  try{
   const type=(file.type.split(';')[0]||(/\.webm$/i.test(file.name)?'video/webm':/\.mp4$/i.test(file.name)?'video/mp4':'')).toLowerCase()
   if(!['video/mp4','video/webm'].includes(type)||file.size<16||file.size>500*1024*1024)throw{response:{status:400,data:{message:'Choose an MP4 or WebM file up to 500 MB / Choisissez un fichier MP4 ou WebM de 500 Mo maximum'}}}
   const fingerprint=await digest(new TextEncoder().encode(file.name+'|'+file.size+'|'+file.lastModified).buffer)
   let old=memory.current;try{old??=JSON.parse(localStorage.getItem(key)||'null')}catch{}
   const name=file.name.length<=180?file.name:file.name.slice(0,170)+file.name.slice(file.name.lastIndexOf('.'))
   const payload={name,mime:type,totalBytes:file.size,fingerprint,...(old?.fingerprint===fingerprint?{uploadId:old.id}:{})}
   let state:UploadState
   try{state=(await api.post('/learning/lessons/'+lessonId+'/video-uploads',payload,{headers,signal})).data.data}
   catch(e:any){if(payload.uploadId&&[404,410].includes(e?.response?.status)){clear();state=(await api.post('/learning/lessons/'+lessonId+'/video-uploads',{name,mime:type,totalBytes:file.size,fingerprint},{headers,signal})).data.data}else throw e}
   remember(fingerprint,state.id)
   const checked=new Set<number>()
   const verifyPrefix=async(s:UploadState)=>{for(const block of s.chunks){if(signal.aborted)throw Error('PAUSED');if(checked.has(block.offset))continue;const bytes=await file.slice(block.offset,block.offset+block.bytes).arrayBuffer();if(await digest(bytes)!==block.sha256){clear();throw{response:{status:409,data:{message:'The selected file differs from the saved upload. Select the original file, or choose this file again to start a new transfer / Le fichier diffère du transfert enregistré. Sélectionnez l’original ou choisissez ce fichier à nouveau pour démarrer un nouveau transfert'}}}}checked.add(block.offset)}}
   await verifyPrefix(state);setProgress(Math.floor(state.offset/file.size*95))
   if(!state.complete){
    let offset=state.offset;setPhase('uploading')
    while(offset<file.size){
     if(paused.current||signal.aborted)throw Error('PAUSED')
     const bytes=await file.slice(offset,Math.min(offset+state.chunkBytes,file.size)).arrayBuffer();let attempts=0
     while(true){
      try{const response=await api.put('/learning/video-uploads/'+state.id+'/part',bytes,{signal,timeout:300000,headers:{...headers,'Content-Type':'application/octet-stream','x-upload-offset':String(offset)}});offset=response.data.data.offset;break}
      catch(e:any){
       if(paused.current||signal.aborted)throw Error('PAUSED')
       if([400,401,403,410,413,415].includes(e?.response?.status)||++attempts>3)throw e
       await new Promise(resolve=>setTimeout(resolve,Math.min(4000,attempts*1000)))
       const fresh:UploadState=(await api.get('/learning/video-uploads/'+state.id,{headers,signal})).data.data
       await verifyPrefix(fresh);if(fresh.offset>offset){offset=fresh.offset;break}
      }
     }
     if(alive.current)setProgress(Math.floor(offset/file.size*95))
    }
    if(alive.current){setPhase('publishing');setProgress(98)}
    await api.post('/learning/video-uploads/'+state.id+'/complete',{}, {signal,timeout:120000,headers:{'x-ui-language':language}})
   }
   clear();if(alive.current){setProgress(100);setPhase('done');setSaved(tr('Vidéo enregistrée. Elle est accessible aux destinataires autorisés de cette séance.','Video saved. Authorized recipients of this session can now access it.'));onUploaded()}
  }catch(e:any){if(alive.current){setPhase(paused.current||signal.aborted?'paused':'error');if(!paused.current&&!signal.aborted)setError(localMessage(e,fr))}}
  finally{pending.current=false}
 }
 const working=['checking','uploading','publishing'].includes(phase)
 return <details open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)} className="dl-video-uploader" data-learning-video-uploader><summary><Upload size={17}/><span>{tr('Envoyer une vidéo aux participants autorisés','Send a video to authorized participants')}</span><Film size={17}/></summary><p>{tr('MP4 ou WebM · 500 Mo maximum. Le transfert se fait par petits blocs vérifiés. Après une coupure ou un rechargement, choisissez le même fichier pour reprendre. Les transferts non publiés expirent après 24 h d’inactivité.','MP4 or WebM · Up to 500 MB. Small verified blocks protect transfers. After a disconnection or reload, choose the same file to resume. Unpublished transfers expire after 24 hours of inactivity.')}</p><input ref={input} type="file" accept=".mp4,.webm,video/mp4,video/webm" className="sr-only" aria-label={tr('Fichier vidéo pédagogique','Learning video file')} disabled={working} onChange={e=>{setFile(e.currentTarget.files?.[0]||null);setPhase('idle');setProgress(0);setError('');setSaved('');e.currentTarget.value=''}}/><div className="dl-video-upload-actions"><button type="button" data-kcs-no-processing="true" disabled={working} onClick={()=>input.current?.click()}><Upload size={15}/>{tr('Choisir une vidéo','Choose video')}</button>{file&&<span data-no-translate>{file.name} · {(file.size/1024/1024).toFixed(1)} {tr('Mo','MB')}</span>}<button type="button" className="dl-resource-primary" data-kcs-no-processing="true" disabled={!file||working} onClick={()=>void run()}><Film size={15}/>{tr('Envoyer / reprendre','Send / resume')}</button>{working&&phase!=='publishing'&&<button type="button" data-kcs-no-processing="true" onClick={()=>{paused.current=true;controller.current?.abort()}}><Pause size={15}/>{tr('Mettre en pause','Pause')}</button>}</div>{phase!=='idle'&&<div className="dl-video-transfer" role="status"><div><strong>{({checking:tr('Vérification des blocs déjà reçus…','Checking previously received blocks…'),uploading:tr('Transfert vers le serveur KCS…','Transferring to the KCS server…'),publishing:tr('Vérification et publication…','Verifying and publishing…'),paused:tr('En pause · choisissez Envoyer / reprendre pour continuer.','Paused · choose Send / resume to continue.'),done:tr('Publication confirmée','Publication confirmed'),error:tr('Publication non confirmée','Publication not confirmed')} as Record<string,string>)[phase]}</strong><span>{progress}%</span></div><progress value={progress} max={100}/></div>}{error&&<p className="dl-resource-error" role="alert">{error}</p>}{saved&&<p className="dl-resource-saved" role="status"><CheckCircle2 size={16}/>{saved}</p>}</details>
}
export default function LearningResourcesPanel({resources,lessonId,canManage=false,onChanged,onDocumentDownload,uploadOpen=false}:{resources:Resource[];lessonId:string;canManage?:boolean;uploadOpen?:boolean;onChanged?:()=>void;onDocumentDownload?:(resource:Resource)=>void}){
 const language=useUIStore(s=>s.language),fr=language==='fr',tr=(a:string,b:string)=>fr?a:b,[preview,setPreview]=useState<Resource|null>(null),[error,setError]=useState(''),[downloading,setDownloading]=useState('')
 const download=async(r:Resource)=>{setError('');setDownloading(r.id);try{if(isVideo(r))nativeDownload(await videoUrl(r.id,'download',language),r.name);else if(onDocumentDownload)onDocumentDownload(r);else{const response=await api.get('/learning/resources/'+r.id,{responseType:'blob'}),url=URL.createObjectURL(response.data);nativeDownload(url,r.name);setTimeout(()=>URL.revokeObjectURL(url),60000)}}catch(e){setError(localMessage(e,fr))}finally{setDownloading('')}}
 return <section className="dl-resource-panel" data-learning-resources><div className="dl-resource-list">{resources.map(r=>isVideo(r)?<article className="dl-video-resource" key={r.id}><span className="dl-video-emblem"><Film size={22}/></span><div><small>{tr('VIDÉO PÉDAGOGIQUE','LEARNING VIDEO')} · {r.mime==='video/mp4'?'MP4':'WebM'}</small><strong data-no-translate>{r.name}</strong><div><button type="button" className="dl-resource-primary" data-kcs-no-processing="true" onClick={()=>setPreview(r)}><Play size={15}/>{tr('Regarder la vidéo','Watch video')}</button><button type="button" data-kcs-no-processing="true" disabled={downloading===r.id} onClick={()=>void download(r)}><Download size={15}/>{tr('Télécharger','Download')}</button></div></div></article>:<button type="button" className="dl-document-resource" data-kcs-no-processing="true" key={r.id} disabled={downloading===r.id} onClick={()=>void download(r)}><Download size={15}/><span data-no-translate>{r.name}</span></button>)}</div>{error&&<p className="dl-resource-error" role="alert">{error}</p>}{canManage&&<VideoUploader lessonId={lessonId} defaultOpen={uploadOpen} onUploaded={()=>onChanged?.()}/>} {preview&&<VideoPlayer resource={preview} onClose={()=>setPreview(null)}/>}</section>
}
