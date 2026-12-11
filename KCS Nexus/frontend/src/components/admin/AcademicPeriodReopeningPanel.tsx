import './academicPeriodReopening.css'
import {useEffect,useRef,useState} from 'react'
import {Unlock,Search,ShieldCheck,RefreshCw,LockKeyhole} from 'lucide-react'
import {academicCalendarAPI} from '@/services/api'
import {ACADEMIC_REPORT_PERIODS,academicPeriodLabel} from '@/constants/academicPeriods'
import {confirmPortalAction,promptPortalAction} from '@/utils/portalActionDialogs'
import {useUIStore} from '@/store/uiStore'
type Teacher={userId:string;employeeNumber:string;user:{firstName:string;middleName?:string|null;lastName:string}}
type Grant={id:string;action:string;effectiveEnabled?:boolean;metadata:{academicYear:string;term:string;teacherUserId:string;reason:string}}
const name=(t:Teacher)=>[t.user.lastName,t.user.middleName,t.user.firstName].filter(Boolean).join(' ')
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const field='w-full min-w-0 rounded-xl border border-sky-200 bg-white p-2.5 text-sm text-slate-900 dark:border-kcs-blue-600 dark:bg-kcs-blue-950 dark:text-white'
export default function AcademicPeriodReopeningPanel({academicYear}:{academicYear:string}){
 const language=useUIStore(s=>s.language),tr=(a:string,b:string)=>language==='fr'?a:b
 const [teachers,setTeachers]=useState<Teacher[]>([]),[grants,setGrants]=useState<Grant[]>([])
 const [term,setTerm]=useState<string>(ACADEMIC_REPORT_PERIODS[0]),[ids,setIds]=useState<string[]>([]),[all,setAll]=useState(false)
 const [query,setQuery]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[notice,setNotice]=useState(''),[failed,setFailed]=useState(false)
 const pending=useRef(false),reasonInput=useRef<HTMLInputElement>(null),generation=useRef(0)
 const load=async()=>{
  const n=++generation.current;setLoading(true)
  try{const {data}=await academicCalendarAPI.reopenings();if(n!==generation.current)return;setTeachers(data.data.teachers);setGrants([...data.data.grants,...(data.data.revocations||[])]);setFailed(false)}
  catch{if(n===generation.current){setFailed(true);setNotice(tr('Chargement impossible. Réessayez avant de modifier les droits.','Loading failed. Retry before changing permissions.'))}}
  finally{if(n===generation.current)setLoading(false)}
 }
 useEffect(()=>{setIds([]);setAll(false);setNotice('');void load();return()=>{generation.current++}},[academicYear])
 const change=async(enabled:boolean,targetIds=ids,everyone=all,targetTerm=term)=>{
  if(pending.current||(!everyone&&!targetIds.length))return
  pending.current=true
  try{
   let why=reason.trim()
   if(why.length<3){
    const value=await promptPortalAction(tr('Indiquez le motif de cette autorisation ou révocation (3 caractères minimum).','Enter the reason for this permission or revocation (at least 3 characters).'),reason)
    if(value===null)return
    why=value.trim();setReason(why)
    if(why.length<3){setNotice(tr('Le motif doit contenir au moins 3 caractères.','The reason must contain at least 3 characters.'));reasonInput.current?.focus();return}
   }
   const audience=everyone?tr('Tous les enseignants','All teachers'):teachers.filter(t=>targetIds.includes(t.userId)).map(name).join(', ')
   const ok=await confirmPortalAction((enabled?tr('Autoriser les corrections et les nouvelles soumissions ?','Allow corrections and new submissions?'):tr('Révoquer cette dérogation ? La période restera protégée.','Revoke this permission? The period will remain protected.'))+'\n'+academicYear+' · '+academicPeriodLabel(targetTerm,language)+'\n'+audience+'\n'+why)
   if(!ok)return
   setBusy(true);setNotice('')
   await academicCalendarAPI.reopenPeriod({academicYear,term:targetTerm,teacherUserIds:targetIds,allTeachers:everyone,enabled,confirmed:true,reason:why})
   await load();window.dispatchEvent(new Event('kcs-academic-period-closed'))
   setNotice(enabled?tr('Autorisation enregistrée. Les enseignants concernés peuvent corriger cette période.','Permission saved. Selected teachers can correct this period.'):tr('Révocation enregistrée. Les droits concernés sont retirés.','Revocation saved. The selected permissions have been removed.'))
  }catch(e:any){setNotice(e?.response?.data?.message||tr('Le serveur n’a pas confirmé la modification. Réessayez.','The server did not confirm the change. Please retry.'))}
  finally{pending.current=false;setBusy(false)}
 }
 const visible=teachers.filter(t=>normalize(name(t)+' '+t.employeeNumber).includes(normalize(query)))
 const label=(id:string)=>id==='*'?tr('Tous les enseignants','All teachers'):teachers.find(t=>t.userId===id)?name(teachers.find(t=>t.userId===id)!):tr('Enseignant archivé','Archived teacher')
 return <details data-period-reopenings className="mt-5 rounded-2xl border border-sky-300 bg-sky-50 p-4 text-kcs-blue-950 dark:border-sky-700 dark:bg-kcs-blue-900 dark:text-white">
  <summary className="flex cursor-pointer items-center gap-2 font-extrabold"><Unlock size={18}/>{tr('Réouvrir les corrections pour des enseignants','Reopen corrections for teachers')}</summary>
  <p className="my-3 text-sm">{tr('Accordez ou retirez une dérogation pour un, plusieurs ou tous les enseignants. La dernière décision applicable remplace la précédente, même après une autorisation de groupe. Le calendrier général et les notes restent conservés.','Grant or revoke correction access for one, several or all teachers. The latest matching decision replaces the previous one, including after a group permission. The general calendar and grades are preserved.')}</p>
  <button type="button" data-kcs-no-processing="true" className="btn-secondary mb-3" disabled={busy||loading} onClick={()=>void load()}><RefreshCw size={15}/>{tr('Actualiser les droits','Refresh permissions')}</button>
  <fieldset disabled={busy||loading||failed} className="min-w-0">
   <div className="grid gap-3 md:grid-cols-2">
    <label className="grid gap-1 text-xs font-bold">{tr('Période concernée','Period')}<select className={field} value={term} onChange={e=>setTerm(e.target.value)}>{ACADEMIC_REPORT_PERIODS.map(t=><option key={t} value={t}>{academicPeriodLabel(t,language)}</option>)}</select></label>
    <label className="grid gap-1 text-xs font-bold">{tr('Motif · obligatoire pour confirmer','Reason · required to confirm')}<input ref={reasonInput} className={field} value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} placeholder={tr('Ex. correction des notes','E.g. grade corrections')}/></label>
   </div>
   <label className="my-3 flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/>{tr('Tous les enseignants','All teachers')}</label>
   {!all&&<><label className="flex items-center gap-2"><Search size={17}/><input className={field} placeholder={tr('Rechercher par nom ou numéro professionnel','Search by name or employee number')} value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="my-3 max-h-52 overflow-y-auto rounded-xl border border-sky-200 p-2 dark:border-kcs-blue-600">{visible.map(t=><label key={t.userId} className="flex items-center gap-2 rounded-lg p-2 text-sm hover:bg-sky-100 dark:hover:bg-kcs-blue-800"><input type="checkbox" checked={ids.includes(t.userId)} onChange={e=>setIds(old=>e.target.checked?[...old,t.userId]:old.filter(id=>id!==t.userId))}/>{name(t)} · {t.employeeNumber}</label>)}{!visible.length&&<p className="p-2 text-sm">{tr('Aucun enseignant trouvé.','No matching teacher.')}</p>}</div><p className="mb-3 break-words text-xs">{tr('Sélection','Selected')}: {teachers.filter(t=>ids.includes(t.userId)).map(name).join(', ')||'—'}</p></>}
   <button type="button" data-kcs-no-processing="true" className="btn-primary" disabled={busy||(!all&&!ids.length)} onClick={()=>void change(true)}><ShieldCheck size={16}/>{tr('Autoriser les corrections et soumissions','Allow corrections and submissions')}</button>
   <div className="mt-4 grid gap-2">{grants.filter(g=>g.metadata.academicYear===academicYear).map(g=>{const enabled=g.effectiveEnabled??g.action!=='ACADEMIC_PERIOD_REOPENING_REVOKED';return <article key={g.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-white p-3 text-sm dark:border-kcs-blue-600 dark:bg-kcs-blue-950"><div className="min-w-0"><b>{academicPeriodLabel(g.metadata.term,language)}</b><p>{label(g.metadata.teacherUserId)}</p><p className="mt-1 text-xs">{enabled?tr('Dérogation accordée','Permission granted'):tr('Dérogation révoquée','Permission revoked')} · {g.metadata.reason}</p></div><button type="button" data-kcs-no-processing="true" className={enabled?'inline-flex items-center gap-2 rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white':'period-allow-again'} disabled={busy} onClick={()=>void change(!enabled,g.metadata.teacherUserId==='*'?[]:[g.metadata.teacherUserId],g.metadata.teacherUserId==='*',g.metadata.term)}>{enabled?<LockKeyhole size={14}/>:<Unlock size={14}/>} {enabled?tr('Révoquer','Revoke'):tr('Autoriser à nouveau','Allow again')}</button></article>})}</div>
  </fieldset>
  {(notice||loading)&&<p className="my-3 rounded-xl border border-sky-200 p-3 text-sm font-semibold dark:border-sky-700" role="status">{loading?tr('Chargement des droits…','Loading permissions…'):notice}</p>}
 </details>
}
