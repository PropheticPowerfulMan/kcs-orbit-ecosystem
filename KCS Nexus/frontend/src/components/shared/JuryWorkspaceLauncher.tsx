import {useCallback,useEffect,useRef,useState} from 'react'
import {useLocation} from 'react-router-dom'
import {Award,Loader2,RefreshCw} from 'lucide-react'
import {api} from '@/services/api'
import {useAuthStore} from '@/store/authStore'
import {useUIStore} from '@/store/uiStore'
type Launch={url:string;until:number}
/** Preserve native installed-app links; refresh stale tickets within the same user gesture. */
export default function JuryWorkspaceLauncher({className,compact=false}:{className:string;compact?:boolean}){
 const userId=useAuthStore(s=>s.user?.id),fr=useUIStore(s=>s.language)==='fr',location=useLocation()
 const [allowed,setAllowed]=useState(false),[ready,setReady]=useState<Launch|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false)
 const alive=useRef(0),pending=useRef<Promise<Launch|null>|null>(null),latest=useRef<Launch|null>(null)
 const configured=import.meta.env.VITE_JURY_ENABLED==='true'&&Boolean(import.meta.env.VITE_JURY_PUBLIC_URL)
 const workspace=location.pathname.startsWith('/admin')?'admin':location.pathname.split('/').slice(0,3).join('/')
 const prepare=useCallback(()=>{
  if(pending.current)return pending.current
  const epoch=alive.current,owner=userId,current=()=>alive.current===epoch&&useAuthStore.getState().user?.id===owner
  setBusy(true)
  const request=(async()=>{try{
   const access=await api.get('/jury/access',{headers:{'x-silent-feedback':'true'}})
   if(!current())return null
   setAllowed(access.data?.data?.enabled===true)
   if(!access.data?.data?.enabled)return null
   const response=await api.post('/jury/launch',{}, {headers:{'x-silent-feedback':'true'}}),data=response.data?.data,url=new URL(data.url),expected=new URL(import.meta.env.VITE_JURY_PUBLIC_URL)
   if(!current())return null
   if(url.origin!==expected.origin||url.pathname.replace(/\/+$/,'')!==expected.pathname.replace(/\/+$/,'')||url.username||url.password)throw Error('Invalid Jury destination')
   const remaining=Date.parse(data.expiresAt)-Date.parse(data.serverUtc)
   const launch={url:url.href,until:Date.now()+(Number.isFinite(remaining)?Math.max(0,Math.min(180000,remaining-30000)):180000)}
   latest.current=launch;setReady(launch);setFailed(false);return launch
  }catch{if(current()){latest.current=null;setReady(null);setFailed(true)}return null}finally{if(current())setBusy(false)}})()
  pending.current=request
  void request.finally(()=>{if(pending.current===request)pending.current=null})
  return request
 },[userId,workspace])
 useEffect(()=>{
  ++alive.current;setAllowed(false);setReady(null);latest.current=null;pending.current=null;setFailed(false)
  if(!configured||!userId)return
  const refresh=()=>{if(navigator.onLine&&document.visibilityState!=='hidden'&&(!latest.current||latest.current.until-Date.now()<90000))void prepare()}
  refresh();const timer=setInterval(refresh,45000);addEventListener('online',refresh);addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh)
  return()=>{++alive.current;clearInterval(timer);removeEventListener('online',refresh);removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}
 },[configured,userId,workspace,prepare])
 const openFresh=async()=>{
  const destination=window.open('about:blank','_blank');if(destination)destination.opener=null
  const launch=await prepare()
  if(!launch){destination?.close();return}
  if(destination)destination.location.replace(launch.url)
 }
 if(!configured||(!allowed&&!failed))return null
 const label='KCS Nexus Jury'
 return ready?<a className={className} href={ready.url} target="_blank" rel="noopener noreferrer" title={label} data-jury-launch data-kcs-no-processing="true" onClick={event=>{
  if(Date.now()>=ready.until){event.preventDefault();void openFresh();return}
  latest.current=null;setTimeout(()=>{setReady(null);void prepare()},250)
 }}><Award size={18}/>{!compact&&<span>{label}</span>}</a>:<button type="button" className={className} title={label} onClick={()=>void openFresh()} disabled={busy} aria-busy={busy} data-kcs-no-processing="true" data-jury-launch>{busy?<Loader2 size={18} className="animate-spin"/>:failed?<RefreshCw size={18}/>:<Award size={18}/>} {!compact&&<span>{busy?(fr?'Préparation de Jury…':'Preparing Jury…'):failed?(fr?'Réessayer Jury':'Retry Jury'):label}</span>}</button>
}
