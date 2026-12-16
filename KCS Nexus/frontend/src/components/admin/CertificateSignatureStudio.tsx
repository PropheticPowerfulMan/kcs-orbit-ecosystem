import {certificateSignerName} from '@/utils/certificateNarrative'
import {useEffect,useRef,useState} from 'react'
import {Check,FileSignature,Loader2,PenTool,QrCode,RefreshCw,Save,ShieldCheck,Trash2,Upload} from 'lucide-react'
import {schoolAwardsAPI} from '@/services/api'
import {useUIStore} from '@/store/uiStore'

type Role='administrator'|'principal'|'headOfSchool'|'st'
type Entry={name:string;image:string|null}
type Model={kind:string;fr:string;en:string;principal:string;pair:string;recommended:string}
type Studio={revision:number;models:Model[];people:Partial<Record<Role,Entry>>;rolePairs:Record<string,Role[]>}
const roles:Role[]=['administrator','headOfSchool','st','principal']
const field='block w-full min-w-0 rounded-xl border border-slate-400 bg-[#f1f4f3] px-3 py-2.5 text-sm text-slate-900 dark:border-slate-500 dark:bg-[#102639] dark:text-white'
const action='inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50'
const panel='min-w-0 space-y-4 rounded-2xl border border-slate-300 bg-[#edf2f1] p-4 dark:border-slate-600 dark:bg-[#142f45] sm:p-5'
const normalize=(value:string)=>value.trim().normalize('NFC').toLowerCase().replace(/\s+/g,' ')

export default function CertificateSignatureStudio(){
 const fr=useUIStore(s=>s.language)==='fr'
 const tr=(a:string,b:string)=>fr?a:b
 const labels:Record<Role,string>={
  administrator:tr('Administrateur scolaire','School Administrator'),headOfSchool:tr('Chef d’établissement','Head of School'),
  st:tr('ST · Directeur du curriculum','ST · Director of Curriculum'),principal:tr('Préfet des études','Principal')
 }
 const [data,setData]=useState<Studio>(),[role,setRole]=useState<Role>('administrator'),[kind,setKind]=useState('attendance')
 const [pair,setPair]=useState(''),[name,setName]=useState(''),[image,setImage]=useState(''),[consent,setConsent]=useState(false)
 const [busy,setBusy]=useState(true),[error,setError]=useState(''),[success,setSuccess]=useState('')
 const file=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDialogElement>(null)
 const model=data?.models.find(m=>m.kind===kind)
 const active=pair||model?.pair||''
 const signers=data?.rolePairs[active]||[]
 const displayName=(v?:string)=>certificateSignerName(v,fr?'fr':'en')
 const ink=data?.people[role]
 const titles=(r:Role[])=>r.map(x=>labels[x]).join(' + ')
 const reset=()=>{setError('');setSuccess('');setImage('');setConsent(false);setName('');if(file.current)file.current.value=''}
 const load=async()=>{
  setBusy(true);reset();setPair('')
  try{setData((await schoolAwardsAPI.signatureStudio()).data.data)}
  catch{setError(tr('Chargement impossible. Réessayez.','Unable to load. Please retry.'))}
  finally{setBusy(false)}
 }
 useEffect(()=>{void load()},[])
 const save=async(edit:Record<string,unknown>)=>{
  if(!data||busy)return
  setBusy(true);setError('');setSuccess('')
  try{
   const result=await schoolAwardsAPI.saveSignature({revision:data.revision,...edit})
   setData(result.data.data);reset();setPair('')
   setSuccess(edit.action==='remove'?tr('Signature retirée des prochaines émissions.','Signature removed from future documents.'):tr('Enregistré pour les prochains documents.','Saved for future documents.'))
  }catch(e:any){
   const status=e.response?.status
   setError(status===409?tr('Vérifiez le nom du préfet et actualisez les signatures avant de réessayer.','Check the Principal’s name and refresh the signatures before retrying.'):status===400||status===413?tr('Vérifiez le nom et choisissez une signature lisible à l’encre foncée, de 2 Mo maximum.','Check the name and choose a legible dark signature up to 2 MB.'):tr('Enregistrement non confirmé. Actualisez pour vérifier.','Save not confirmed. Refresh to check.'))
  }finally{setBusy(false)}
 }
 const selectFile=async(f?:File)=>{
  if(!f)return
  reset()
  if(!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>2097152){setError(tr('PNG, JPEG ou WebP, 2 Mo maximum.','PNG, JPEG or WebP, 2 MB maximum.'));return}
  setBusy(true)
  try{
   const raw=await new Promise<string>((yes,no)=>{const r=new FileReader();r.onload=()=>yes(String(r.result));r.onerror=no;r.readAsDataURL(f)})
   const sample=new Image();sample.src=raw;await sample.decode()
   if(sample.width*sample.height>12000000)throw Error()
   setImage(raw)
   setName(displayName(ink?.name)||(role==='principal'?model?.principal||'':''))
  }catch{setError(tr('Image illisible ou trop grande. Recadrez la signature.','Unreadable or oversized image. Crop around the signature.'))}
  finally{setBusy(false)}
 }
 const ready=(r:Role)=>Boolean(data?.people[r]?.image&&(r!=='principal'||normalize(data.people[r]?.name||'')===normalize(model?.principal||'')))
 return <section data-signature-studio className="min-w-0 space-y-4 text-slate-900 dark:text-slate-100">
  <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#123047] p-5 text-white">
   <div className="max-w-2xl space-y-1"><h2 className="flex items-center gap-2 text-xl font-bold !text-white"><PenTool size={21} className="text-amber-300"/>{tr('Signatures officielles','Official signatures')}</h2>
   <p className="text-sm !text-slate-200">{tr('Importez chaque signature une fois. Nexus applique les règles du modèle à l’impression et à l’envoi.','Upload each signature once. Nexus applies the selected model’s rules when printing and sending.')}</p></div>
   <button type="button" className={action+' border border-white/40 bg-white/10 !text-white'} disabled={busy} onClick={()=>void load()}><RefreshCw size={16}/>{tr('Actualiser','Refresh')}</button>
  </header>
  {busy&&<p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="animate-spin" size={18}/>{tr('Traitement en cours…','Working…')}</p>}
  {error&&<p role="alert" className="rounded-xl bg-red-100 p-3 text-sm font-bold !text-red-950">{error}</p>}
  {success&&<p role="status" className="rounded-xl bg-teal-100 p-3 text-sm font-bold !text-teal-950">{success}</p>}
  {data&&<>
   <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
    {roles.map(r=><button type="button" data-signer={r} disabled={busy} key={r} aria-pressed={role===r} onClick={()=>{if(role!==r){reset();setRole(r)}}}
     className={'min-w-0 space-y-2 rounded-2xl border p-3 text-left sm:p-4 transition '+(role===r?'border-teal-700 bg-teal-100 ring-1 ring-teal-700 dark:border-teal-300 dark:bg-[#164254]':'border-slate-300 bg-[#edf2f1] hover:border-teal-600 dark:border-slate-600 dark:bg-[#142f45]')}>
     <span className="flex items-center justify-between gap-1 text-xs font-bold sm:text-sm">{labels[r]}{role===r&&<Check className="hidden shrink-0 sm:block" size={17}/>}</span>
     <span className="block truncate text-xs">{displayName(data.people[r]?.name)||tr('Aucun nom enregistré','No name recorded')}</span>
     <span className={'inline-flex rounded-full px-2 py-1 text-[11px] font-bold '+(data.people[r]?.image?'bg-emerald-100 text-emerald-950':'bg-amber-100 text-amber-950')}>{data.people[r]?.image?tr('Importée','Uploaded'):tr('À importer','Upload required')}</span>
    </button>)}
   </div>
   <div className="grid min-w-0 gap-4 xl:grid-cols-2">
    <article className={panel}><h3 className="flex items-center gap-2 font-bold"><FileSignature size={20}/>{labels[role]}</h3>
     <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-slate-400 bg-[#fcfaf4] px-4">
      {image||ink?.image?<img src={image||ink?.image||''} alt={tr('Aperçu de la signature','Signature preview')} className="max-h-28 max-w-full object-contain"/>:<span className="text-center text-sm font-semibold text-slate-700">{tr('Encre foncée sur fond blanc ou transparent','Dark ink on a white or transparent background')}</span>}
     </div>
     <div className="flex flex-wrap gap-2">
      <input aria-label={tr('Fichier de signature','Signature file')} type="file" accept="image/png,image/jpeg,image/webp" ref={file} hidden onChange={e=>void selectFile(e.currentTarget.files?.[0])}/>
      <button type="button" disabled={busy} className={action+' bg-[#1c5168] !text-white'} onClick={()=>file.current?.click()}><Upload size={17}/>{ink?.image?tr('Remplacer','Replace'):tr('Importer la signature','Upload signature')}</button>
      {ink?.image&&!image&&<button type="button" disabled={busy} className={action+' border border-red-400 text-red-800 dark:text-red-200'} onClick={()=>dialog.current?.showModal()}><Trash2 size={16}/>{tr('Retirer','Remove')}</button>}
     </div>
     <p className="text-xs leading-5">PNG · JPEG · WebP · {tr('2 Mo maximum. Recadrez la signature avant de la choisir.','Up to 2 MB. Crop around the signature before choosing it.')}</p>
     {image&&<>
      <label className="block text-sm font-bold">{tr('Nom complet du signataire','Full name of signer')}
       <input maxLength={72} value={name} disabled={busy} onChange={e=>{setName(e.target.value);setConsent(false)}} className={field+' mt-2'}/></label>
      {role==='principal'&&<p className="text-xs">{tr('Le nom doit correspondre au préfet défini dans les paramètres du document.','The name must match the Principal in document settings.')}</p>}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" disabled={busy} checked={consent} onChange={e=>setConsent(e.target.checked)}/>{tr('Je confirme avoir l’autorisation de ce signataire pour les documents indiqués.','I confirm that this signer has authorized use for the listed documents.')}</label>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy||!consent||name.trim().length<2} className={action+' bg-teal-700 !text-white'} onClick={()=>void save({action:'upload',role,name,image,authorized:true})}><Save size={17}/>{tr('Enregistrer la signature','Save signature')}</button>
      <button className={action} type="button" disabled={busy} onClick={reset}>{tr('Annuler','Cancel')}</button></div>
     </>}
     <details><summary className="cursor-pointer text-sm font-semibold">{tr('Documents associés','Assigned documents')} · {data.models.filter(m=>data.rolePairs[m.pair].includes(role)).length}</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{data.models.filter(m=>data.rolePairs[m.pair].includes(role)).map(m=><li key={m.kind}>{fr?m.fr:m.en}</li>)}</ul>
     </details>
    </article>
    <article className={panel}>
     <h3 className="flex items-center gap-2 font-bold"><ShieldCheck size={19}/>{tr('Apposition automatique','Automatic placement')}</h3>
     <label className="block text-sm font-semibold">{tr('Modèle de document','Document template')}
      <select disabled={busy} className={field+' mt-2'} value={kind} onChange={e=>{setKind(e.target.value);setPair('');setSuccess('')}}>{data.models.map(m=><option key={m.kind} value={m.kind}>{fr?m.fr:m.en}</option>)}</select>
     </label>
     <label className="block text-sm font-semibold">{tr('Signataires','Signers')}
      <select disabled={busy||!!image} className={field+' mt-2'} value={active} onChange={e=>{setPair(e.target.value);setSuccess('')}}>{Object.entries(data.rolePairs).map(([k,v])=><option key={k} value={k}>{titles(v)}</option>)}</select>
     </label>
     <div className="rounded-xl border border-amber-400/80 bg-[#fffaf0] p-3 text-center !text-slate-900">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider !text-amber-900">{tr('Aperçu du pied de page','Footer preview')}</p>
      <div className="grid grid-cols-[minmax(0,1fr)_38px_minmax(0,1fr)] items-start gap-2">
       {[0,1,2].map(i=>{
        if(i===1)return <QrCode key={i} aria-label="QR" className="mt-3 text-slate-800" size={36}/>
        if(i===0&&signers.length===1)return <div key={i}/>
        const r=signers[i===0?0:signers.length-1]
        const person=data.people[r]
        return <div key={i} className="min-w-0 break-words text-[11px] leading-4">
         <div className="mb-1 flex h-14 items-center justify-center border-b border-amber-900">{ready(r)?<img className="max-h-12 max-w-full object-contain" src={person?.image||''} alt={labels[r]}/>:<span className="text-amber-900">{tr('À signer','Signature needed')}</span>}</div>
         <b>{displayName(r==='principal'?model?.principal:person?.name)}</b><div>{displayName(r==='principal'?model?.principal:person?.name)===labels[r]?'':labels[r]}</div>
        </div>
       })}
      </div>
     </div>
     {signers.some(r=>!ready(r))&&<p className="rounded-lg bg-amber-100 p-3 text-sm !text-amber-950">{tr('Une signature manque ou le nom du préfet a changé. La ligne restera libre pour une signature manuscrite.','A signature is missing or the Principal’s name has changed. The line will remain blank for signing by hand.')}</p>}
     {active!==model?.pair&&<button type="button" className={action+' bg-teal-700 !text-white'} disabled={busy||!!image} onClick={()=>void save({action:'rule',kind,pair:active})}><Save size={17}/>{tr('Enregistrer pour ce modèle','Save for this template')}</button>}
     {model&&active!==model.recommended&&<button type="button" className={action} disabled={busy||!!image} onClick={()=>setPair(model.recommended)}>{tr('Reprendre la règle KCS','Use KCS default')}</button>}
     <p className="text-xs leading-5">{tr('Activez les signatures et le sceau lors de l’émission. Les PDF déjà émis restent inchangés.','Enable signatures and seal when issuing documents. Previously issued PDFs remain unchanged.')}</p>
    </article>
   </div>
   <dialog ref={dialog} className="fixed inset-0 m-auto w-[min(92vw,420px)] rounded-2xl bg-[#edf2f1] p-6 text-slate-900 shadow-2xl backdrop:bg-slate-950/65 dark:bg-[#132e44] dark:text-white" aria-labelledby="confirm-signature-removal">
    <h3 id="confirm-signature-removal" className="text-lg font-bold">{tr('Retirer la signature ?','Remove signature?')}</h3>
    <p className="my-4 text-sm">{displayName(ink?.name)===labels[role]?labels[role]:displayName(ink?.name)+" · "+labels[role]}. {tr('La signature ne sera plus apposée sur les futurs documents.','This signature will no longer appear on future documents.')}</p>
    <div className="flex justify-end gap-2"><button type="button" className={action} onClick={()=>dialog.current?.close()}>{tr('Annuler','Cancel')}</button><button type="button" className={action+' bg-red-700 !text-white'} onClick={()=>{dialog.current?.close();void save({action:'remove',role,confirmed:true})}}>{tr('Confirmer le retrait','Confirm removal')}</button></div>
   </dialog>
  </>}
 </section>
}
