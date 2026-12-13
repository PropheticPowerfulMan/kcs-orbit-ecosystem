import {useEffect,useState} from 'react'
import {useLocation} from 'react-router-dom'
import {Boxes,Loader2} from 'lucide-react'
import {api} from '@/services/api'
import {useAuthStore} from '@/store/authStore'
import {useUIStore} from '@/store/uiStore'
import {launchNexusWorkspace} from '@/utils/launchNexusWorkspace'
import {alertPortalMessage} from '@/utils/portalActionDialogs'
export default function AssetWorkspaceLauncher({className}:{className:string}){
 const user=useAuthStore(s=>s.user),language=useUIStore(s=>s.language),theme=useUIStore(s=>s.theme),location=useLocation()
 const [available,setAvailable]=useState(false)
 useEffect(()=>{let alive=true;setAvailable(false);if(user)api.get('/asset-sentinel/access',{headers:{'x-silent-feedback':'true'}}).then(r=>{if(alive)setAvailable(r.data?.data?.enabled===true)}).catch(()=>{});return()=>{alive=false}},[user?.id])
 const [busy,setBusy]=useState(false),[manual,setManual]=useState<string|null>(null)
 if(!available||!user)return null
 const open=async()=>{
  if(busy)return
  setBusy(true);setManual(null)
  const owner=user.id,path=location.pathname
  const workspace=user.id==='configured-superadmin'?'admin':path.startsWith('/portal/senior')?'senior':path.startsWith('/portal/discipline')?'discipline':path.startsWith('/admin')?'admin':path.split('/')[2]||user.role
  try{
   const result=await launchNexusWorkspace('assets',async()=>{
    const response=await api.post('/asset-sentinel/launch',{}, {headers:{'X-Asset-Workspace':workspace,'x-silent-feedback':'true'}})
    return response.data.data.url
   },{language,theme,isCurrent:()=>useAuthStore.getState().user?.id===owner&&window.location.pathname===path})
   if(result?.manualUrl)setManual(result.manualUrl)
  }catch{await alertPortalMessage(language==='fr'?'Le module Patrimoine n’a pas pu être ouvert. Vérifiez votre connexion et réessayez.':'The Assets workspace could not be opened. Check your connection and retry.')}
  finally{setBusy(false)}
 }
 return <>{manual?<a href={manual} target="_blank" rel="noopener noreferrer" className={className} onClick={()=>setManual(null)}><Boxes size={18}/><span>{language==='fr'?'Ouvrir Patrimoine KCS':'Open KCS Assets'}</span></a>:<button type="button" onClick={()=>void open()} disabled={busy} aria-busy={busy} className={className}><span>{busy?<Loader2 size={18} className="animate-spin"/>:<Boxes size={18}/>}</span><span>{language==='fr'?'Patrimoine · KCS Assets':'KCS Assets · Protection'}</span></button>}</>
}
