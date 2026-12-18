import {useEffect,useRef,useState} from 'react'
import {Download} from 'lucide-react'
import {api,API_BASE} from '@/services/api'
import {useAuthStore} from '@/store/authStore'
import SchoolFormDialog from '@/components/shared/SchoolFormDialog'

export type Portable={state:'idle'|'running'|'failed'|'ready';size?:number;sha256?:string;at?:number;snapshot?:number}

export default function PortableBackup({info,disabled,fr,refresh}:{info?:Portable;disabled:boolean;fr:boolean;refresh:(submitted:boolean)=>void}){
 const submitting=useRef(false)
 const [open,setOpen]=useState(false),[pass,setPass]=useState(''),[again,setAgain]=useState(''),[busy,setBusy]=useState(false)
 const [status,setStatus]=useState('')
 const tr=(a:string,b:string)=>fr?a:b
 const close=()=>{setPass('');setAgain('');setOpen(false)}
 const ready=info?.state==='ready'
 useEffect(()=>{if(ready||info?.state==='running'){setOpen(false);setPass('');setAgain('')}},[info?.state,ready])
 const valid=pass===again&&pass.trim()===pass&&pass.length>=20&&pass.length<=100&&!/[\r\n\x00]/.test(pass)
 const prepare=async()=>{
  if(!valid||disabled||busy||submitting.current||ready||info?.state==='running')return
  submitting.current=true
  let submitted=false
  setBusy(true)
  try{
   await api.post('/server-console/portable',{password:pass,confirmation:'EXPORT'},{headers:{'x-silent-feedback':'true'}})
   submitted=true
   setStatus(tr('Préparation demandée. Le bouton de téléchargement apparaîtra après vérification.','Preparation requested. Download becomes available after verification.'))
  }catch{setStatus(tr('Préparation non confirmée. Actualisez la page.','Preparation unconfirmed. Refresh this page.'))}
  finally{submitting.current=false;close();refresh(submitted);setBusy(false)}
 }
 const download=async()=>{
  if(!ready||busy)return
  const fileName='KCS-Restic-'+info.at+'.tar'
  setBusy(true);setStatus('')
  try{
   const handle=typeof (window as any).showSaveFilePicker==='function'?await (window as any).showSaveFilePicker({suggestedName:fileName}):null
   const url=new URL(API_BASE+'/server-console/portable/'+info.sha256,location.origin)
   if(url.origin!==location.origin)throw new Error()
   const res=await fetch(url,{headers:{Authorization:'Bearer '+useAuthStore.getState().token},redirect:'error',cache:'no-store'})
   if(!res.ok||!res.body||Number(res.headers.get('Content-Length'))!==info.size)throw new Error()
   if(handle)await res.body.pipeTo(await handle.createWritable())
   else{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(await res.blob());a.download=fileName;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
   }
   setStatus(tr('Vérifiez la taille du fichier et son empreinte SHA-256 avant de le ranger.','Check the file size and SHA-256 before storing it.'))
  }catch(e:any){if(e.name!=='AbortError')setStatus(tr('Téléchargement interrompu. Vérifiez la session et l’espace disponible.','Download interrupted. Check your session and free space.'))}
  finally{setBusy(false)}
 }
 return <section>
  <h3><Download size={19}/>{tr('Copie chiffrée sur ordinateur','Encrypted computer copy')}</h3>
  <p>{tr('Créez une copie indépendante du dernier point local vérifié. Privilégiez un disque externe avec assez d’espace. Cette copie reste téléchargeable pendant 24 h.','Create an independent copy of the latest verified local checkpoint. Choose an external disk with enough space. Download remains available for 24 hours.')}</p>
  {info?.state==='running'?<p role="status">{tr('Chiffrement et vérification en cours…','Encrypting and verifying…')}</p>:ready?<>
    <p>{new Date((info.snapshot||0)*1000).toLocaleString(fr?'fr-FR':'en-GB',{timeZone:'Africa/Kinshasa'})} · Kinshasa · {Math.ceil((info.size||0)/1048576)} MiB</p>
    <p>SHA-256 · <code className="break-all">{info.sha256}</code></p>
    <button type="button" onClick={download} disabled={busy}><Download size={16}/>{tr('Enregistrer sur cet ordinateur','Save on this computer')}</button>
  </>:<>
    {info?.state==='failed'&&<p role="alert">{tr('Copie indisponible. Vérifiez la sauvegarde locale avant de réessayer.','Copy unavailable. Check local backup before retrying.')}</p>}
    <button type="button" onClick={()=>setOpen(true)} disabled={disabled||busy}>{tr('Préparer la copie chiffrée','Prepare encrypted copy')}</button>
  </>}
  {status&&!ready&&info?.state!=='running'&&<p role="status">{status}</p>}
  {ready&&status&&!status.startsWith(fr?'Préparation':'Preparation')&&<p role="status">{status}</p>}
  <details className="mt-4"><summary>{tr('Comment récupérer les données ?','How do I recover data?')}</summary>
   <p>{tr('Gardez le fichier TAR et sa phrase secrète à deux endroits distincts. Extraire le TAR donne un dépôt Restic toujours chiffré. Vérifiez son intégrité, choisissez le point et restaurez vers un dossier vide sur une machine isolée. Restic demandera la phrase de cette copie.','Keep the TAR and passphrase in separate places. Extracting the TAR gives you an encrypted Restic repository. Check integrity, choose the snapshot and restore to an empty folder on an isolated machine. Restic will prompt for this copy’s passphrase.')}</p>
   <pre className="whitespace-pre-wrap break-words text-xs">{'restic -r ./KCS-Restic check --read-data\nrestic -r ./KCS-Restic snapshots\nrestic -r ./KCS-Restic restore latest --target ./KCS-Recovery'}</pre>
   <p>{tr('Confiez la réimportation des bases et volumes à l’équipe technique après contrôle du manifeste. Aucun fichier en production n’est remplacé ici.','Have the technical team reimport the databases and volumes after checking the manifest. This page cannot overwrite production files.')}</p>
  </details>
  {open&&!ready&&info?.state!=='running'&&<SchoolFormDialog open title={tr('Protéger la copie','Protect this copy')} busy={busy} onClose={close} footer={<>
   <button type="button" className="btn-secondary" disabled={busy} onClick={close}>{tr('Annuler','Cancel')}</button>
   <button type="button" className="btn-primary" disabled={!valid||busy||disabled} onClick={prepare}>{tr('Chiffrer la copie','Encrypt copy')}</button>
  </>}>
   <p>{tr('Créez une phrase unique de 20 à 100 caractères. Enregistrez-la dans le coffre de l’école avant de continuer. Sans elle, ce fichier sera inutilisable. N’utilisez pas votre mot de passe Nexus.','Choose a unique 20–100 character passphrase. Save it in the school vault before continuing. It is required to recover this file. Do not use your Nexus password.')}</p>
   <label>{tr('Phrase de récupération','Recovery passphrase')}<input type="password" autoComplete="new-password" maxLength={100} value={pass} onChange={e=>setPass(e.target.value)} className="my-3 block w-full rounded-xl border p-3 text-slate-900 dark:bg-slate-800 dark:text-white"/></label>
   <label>{tr('Confirmez la phrase','Confirm passphrase')}<input type="password" autoComplete="new-password" maxLength={100} value={again} onChange={e=>setAgain(e.target.value)} className="my-3 block w-full rounded-xl border p-3 text-slate-900 dark:bg-slate-800 dark:text-white"/></label>
   {!!again&&!valid&&<p role="alert">{tr('Vérifiez la longueur et la concordance des deux saisies.','Check length and ensure both entries match.')}</p>}
  </SchoolFormDialog>}
 </section>
}
