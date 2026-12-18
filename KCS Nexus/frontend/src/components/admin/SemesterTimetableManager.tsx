import { confirmPortalAction } from '@/utils/portalActionDialogs'
import '@/components/shared/TimetableSurfaces.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, Plus, Save, Trash2, UsersRound } from 'lucide-react'
import { academicCalendarAPI } from '@/services/api'
import { useUIStore } from '@/store/uiStore'

type Row={sharedId?:string;id:string;grade:string;classGroup:string;day:string;period:number;startTime:string;endTime:string;subject:string;teacherName:string;room:string}
const grades=['K3','K4','K5',...Array.from({length:12},(_,i)=>`Grade ${i+1}`)],days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
const emptyRow=(grade='K3',classGroup=''):Row=>({id:crypto.randomUUID(),grade,classGroup,day:'Monday',period:1,startTime:'08:00',endTime:'08:45',subject:'',teacherName:'',room:''})
const keyOf=(row:Pick<Row,'grade'|'classGroup'>)=>`${row.grade}::${row.classGroup.trim().toUpperCase()}`,labelOf=(key:string)=>key.split('::').filter(Boolean).join(' · ')
const field='min-w-0 rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-white'
const dayLabel=(day:string,fr:boolean)=>fr?({Monday:'Lundi',Tuesday:'Mardi',Wednesday:'Mercredi',Thursday:'Jeudi',Friday:'Vendredi',Saturday:'Samedi',Sunday:'Dimanche'} as Record<string,string>)[day]||day:day

export default function SemesterTimetableManager({academicYear}:{academicYear:string}){
 const language=useUIStore(s=>s.language),fr=language==='fr',tr=(a:string,b:string)=>fr?a:b
 const[semester,setSemester]=useState(1),[rows,setRows]=useState<Row[]>([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[activeClass,setActiveClass]=useState('K3::'),[promotionPlan,setPromotionPlan]=useState<any>(null),[overrides,setOverrides]=useState<Record<string,string>>({})
 const classKeys=useMemo(()=>[...new Set(rows.map(keyOf))].sort((a,b)=>{const[ag,as]=a.split('::'),[bg,bs]=b.split('::');return grades.indexOf(ag)-grades.indexOf(bg)||as.localeCompare(bs)}),[rows])
 const visible=useMemo(()=>rows.filter(row=>keyOf(row)===activeClass).sort((a,b)=>days.indexOf(a.day)-days.indexOf(b.day)||a.startTime.localeCompare(b.startTime)||a.period-b.period),[rows,activeClass])
 useEffect(()=>{if(!classKeys.includes(activeClass))setActiveClass(classKeys[0]||'K3::')},[classKeys,activeClass])
 type Draft={row:Row;classes:string[];weekdays:string[];editing:boolean}
 const [draft,setDraft]=useState<Draft|null>(null)
 const [revision,setRevision]=useState(''),[reload,setReload]=useState(0),[dirty,setDirty]=useState(false)
 const [problem,setProblem]=useState(''),[section,setSection]=useState(''),[level,setLevel]=useState('Grade 9')
 const panel=useRef<HTMLDivElement>(null)
 const choices=useMemo(()=>Array.from(new Set([...grades.map(g=>g+'::'),...classKeys,...(draft?.classes||[])]))
   .sort((a,b)=>grades.indexOf(a.split('::')[0])-grades.indexOf(b.split('::')[0])||a.localeCompare(b)),[classKeys,draft])
 const loadRows=(entries:Row[])=>entries.map(x=>({...x,classGroup:x.classGroup||'',teacherName:x.teacherName||'',room:x.room||''}))
 useEffect(()=>{
  let active=true
  setBusy(true);setNotice('');setRevision('');setRows([]);setDraft(null);setDirty(false)
  academicCalendarAPI.schedule(academicYear,semester).then(({data})=>{
   if(!active)return
   if(!Array.isArray(data.data)||!data.revision)throw new Error()
   setRows(loadRows(data.data));setRevision(data.revision)
  }).catch(()=>{if(active)setNotice(tr('Chargement impossible. Rechargez avant toute modification.','Loading failed. Retry before making changes.'))})
  .finally(()=>{if(active)setBusy(false)})
  return()=>{active=false}
 },[academicYear,semester,reload])
 const sameSession=(a:Row,b:Row)=>b.sharedId?a.sharedId===b.sharedId:a.id===b.id
 const openDraft=(row?:Row)=>{
  const [grade,group]=activeClass.split('::')
  setDraft({row:row||emptyRow(grade,group),classes:row?rows.filter(x=>sameSession(x,row)).map(keyOf):[activeClass],weekdays:row?[row.day]:[],editing:!!row})
  setLevel(grade);setSection('');setProblem('');setNotice('')
  requestAnimationFrame(()=>panel.current?.scrollIntoView({block:'start'}))
 }
 const selectClass=(key:string)=>{
  if(!draft)return
  const [grade,group]=key.split('::')
  const classes=draft.classes.includes(key)?draft.classes.filter(k=>k!==key):
   [...draft.classes.filter(k=>!k.startsWith(grade+'::')||(group&&k!==grade+'::')),key]
  setDraft({...draft,classes})
 }
 const patch=(values:Partial<Row>)=>{if(draft)setDraft({...draft,row:{...draft.row,...values}})}
 const overlaps=(a:string,b:string)=>a===b||a.split('::')[0]===b.split('::')[0]&&(a.endsWith('::')||b.endsWith('::'))
 const others=draft?rows.filter(x=>!draft.editing||!sameSession(x,draft.row)):[]
 const clashes=draft?others.filter(x=>draft.weekdays.includes(x.day)&&x.startTime<draft.row.endTime&&draft.row.startTime<x.endTime&&draft.classes.some(k=>overlaps(k,keyOf(x)))):[]
 const applyDraft=async()=>{
  if(!draft)return
  const {row,classes,weekdays}=draft
  if(!classes.length||!weekdays.length||row.subject.trim().length<2||!row.teacherName.trim()||!row.startTime||!row.endTime||row.endTime<=row.startTime||!Number.isInteger(row.period)||row.period<1||row.period>20)
   return setProblem(tr('Sélectionnez les classes et les jours, puis vérifiez le cours, l’enseignant, les horaires et la période (1 à 20).','Choose classes and days, and check subject, teacher, times and period (1–20).'))
  const collision=others.find(x=>weekdays.includes(x.day)&&x.startTime<row.endTime&&row.startTime<x.endTime&&x.teacherName.trim().toLowerCase()===row.teacherName.trim().toLowerCase())
  if(collision)return setProblem(tr('Cet enseignant a déjà un cours à cette heure. Modifiez la séance existante pour regrouper les classes.','This teacher already has a lesson at this time. Edit the existing session to combine classes.')+' '+collision.subject+' · '+labelOf(keyOf(collision)))
  if(clashes.length&&!await confirmPortalAction(tr('Les créneaux indiqués se chevauchent. Conserver ces cours en parallèle ?','The listed classes overlap. Keep both lessons in parallel?')))return
  const next=[...others]
  for(const day of weekdays){
   const sharedId=day===row.day&&row.sharedId?row.sharedId:classes.length>1||clashes.some(x=>x.day===day)?crypto.randomUUID():undefined
   for(const key of classes){
    const [grade,classGroup]=key.split('::')
    next.push({...row,id:crypto.randomUUID(),sharedId,grade,classGroup,day,subject:row.subject.trim(),teacherName:row.teacherName.trim(),room:row.room.trim()})
   }
  }
  setRows(next);setActiveClass(classes.includes(activeClass)?activeClass:classes[0]);setDraft(null);setDirty(true);setNotice('')
 }
 const remove=async(row:Row)=>{
  const names=rows.filter(x=>sameSession(x,row)).map(x=>labelOf(keyOf(x))).join(', ')
  if(!await confirmPortalAction(tr('Retirer cette séance pour ','Remove this session for ')+names+' · '+dayLabel(row.day,fr)+' · '+row.subject+' ?'))return
  setRows(c=>c.filter(x=>!sameSession(x,row)));setDirty(true);setNotice('')
 }
 const publish=async()=>{
  if(!revision||draft||!dirty||busy)return
  if(!rows.length&&!await confirmPortalAction(tr('Confirmer un horaire vide pour ce semestre ?','Confirm an empty timetable for this semester?')))return
  setBusy(true);setNotice('')
  try{
   const {data}=await academicCalendarAPI.publishSchedule({academicYear,semester,revision,entries:rows.map(({grade,classGroup,day,period,startTime,endTime,subject,teacherName,room,sharedId})=>({grade,classGroup:classGroup||null,day,period,startTime,endTime,subject,teacherName:teacherName||null,room:room||null,sharedId}))})
   setRows(loadRows(data.data));setRevision(data.revision);setDirty(false)
   setNotice(tr('Horaire publié pour les classes et les enseignants.','Timetable published for classes and teachers.'))
  }catch(error:any){setNotice(error?.response?.data?.message||tr('Publication impossible.','Publication failed.'))}finally{setBusy(false)}
 }

 const preview=async()=>{setBusy(true);try{const{data}=await academicCalendarAPI.previewPromotion({effectiveDate:new Date().toISOString(),passThreshold:70});setPromotionPlan(data.plan);setNotice('')}catch(error:any){setNotice(error?.response?.data?.message||tr('Prévisualisation impossible.','Preview failed.'))}finally{setBusy(false)}}
 const execute=async()=>{if(!promotionPlan||!await confirmPortalAction(tr('Confirmer ce passage de classe audité ?','Confirm this audited class promotion?')))return;setBusy(true);try{const decisions=Object.entries(overrides).filter(([,v])=>v!=='AUTO').map(([studentId,decision])=>({studentId,decision,reason:'Manual Super Administrator decision from Nexus'}));const{data}=await academicCalendarAPI.runPromotion({effectiveDate:new Date().toISOString(),passThreshold:70,force:true,overrides:decisions});setPromotionPlan(data.plan);setNotice(tr('Passage exécuté et synchronisé par Orbit.','Promotion executed and synchronized by Orbit.'))}catch(error:any){setNotice(error?.response?.data?.message||tr('Exécution impossible.','Execution failed.'))}finally{setBusy(false)}}
 const labels=[tr('Classe','Class'),tr('Section','Section'),tr('Jour','Day'),tr('Période','Period'),tr('Début','Start'),tr('Fin','End'),tr('Matière / cours','Subject / course'),tr("Nom complet de l'enseignant",'Teacher full name'),tr('Salle','Room')]
 const btn='inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold disabled:opacity-50',primary=btn+' border-kcs-blue-700 bg-kcs-blue-700 text-white dark:border-sky-300 dark:bg-sky-200 dark:text-slate-950',secondary=btn+' border-sky-200 bg-white text-sky-900 dark:border-kcs-blue-600 dark:bg-kcs-blue-900 dark:text-white'
 return <div className="mt-6 space-y-5"><section className="nexus-timetable-editor rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-kcs-blue-700 dark:bg-kcs-blue-900/50">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 font-black text-kcs-blue-950 dark:text-white"><CalendarClock size={20}/>{tr('Horaire semestriel officiel','Official semester timetable')}</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{tr("Disponible au Superadministrateur et au Principal. Sélectionnez une classe : seuls ses cours s'affichent, sans long défilement.",'Available to the Super Administrator and Principal. Select a class to display only its courses without a long scroll.')}</p></div><label className="text-xs font-bold text-slate-500">{tr('Semestre publié','Published semester')}<select className={`${field} mt-1 block`} disabled={busy||!!draft||dirty} value={semester} onChange={e=>setSemester(Number(e.target.value))}><option value={1}>{tr('Semestre 1','Semester 1')}</option><option value={2}>{tr('Semestre 2','Semester 2')}</option></select></label></div>
  <div className="mt-4 flex flex-wrap items-center gap-3">
   <button type="button" disabled={busy||!!draft||!revision} onClick={()=>openDraft()} className={primary}><Plus size={17}/>{tr('Ajouter un cours · une ou plusieurs classes','Add lesson · one or more classes')}</button>
   <button type="button" disabled={busy||!dirty||!!draft} onClick={publish} className={primary}><Save size={16}/>{tr("Publier l’horaire",'Publish timetable')}</button>
   {dirty&&<span className="text-sm font-bold text-amber-800 dark:text-amber-200">{tr('Modifications non publiées','Unpublished changes')}</span>}
   {(!revision||dirty)&&<button type="button" disabled={busy} className={secondary} onClick={async()=>{if(!dirty||await confirmPortalAction(tr('Abandonner les modifications locales ?','Discard local changes?')))setReload(n=>n+1)}}>{tr('Recharger','Reload')}</button>}
  </div>
  {notice&&<p role="status" className="mt-3 rounded-xl bg-sky-100 p-3 text-sm font-bold text-sky-950 dark:bg-kcs-blue-800 dark:text-white">{notice}</p>}
  {draft&&<div ref={panel} className="mt-4 scroll-mt-24 space-y-4 rounded-2xl border border-sky-200 bg-white p-4 text-sm text-slate-800 dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-slate-100">
   <div className="flex flex-wrap justify-between gap-2"><strong>{draft.editing?tr('Modifier la séance','Edit session'):tr('Nouveau cours','New lesson')} · {academicYear} · S{semester}</strong>
    <span>{tr('Classes sélectionnées','Selected classes')} · {draft.classes.length}</span></div>
   <div className="grid gap-3 sm:grid-cols-3">{(['subject','teacherName','room'] as const).map((k,i)=>
    <label className="min-w-0 font-semibold" key={k}>{labels[6+i]}<input className={field+' mt-1 block w-full'} maxLength={[160,180,80][i]} value={draft.row[k]} onChange={e=>patch({[k]:e.target.value})} placeholder={['Drama',tr('Nom officiel','Registered name'),'B12'][i]}/></label>)}</div>
   <fieldset><legend className="mb-2 font-bold">{tr('Classes réunies pour ce cours','Classes attending together')}</legend>
    <div className="flex flex-wrap gap-2">{choices.map(k=><button type="button" key={k} aria-pressed={draft.classes.includes(k)} onClick={()=>selectClass(k)} className={draft.classes.includes(k)?primary:secondary}>{labelOf(k)}</button>)}</div>
    <details className="mt-3"><summary className="cursor-pointer font-bold">{tr('Ajouter une section précise','Add a specific section')}</summary>
     <div className="mt-2 flex flex-wrap gap-2"><select aria-label={labels[0]} className={field} value={level} onChange={e=>setLevel(e.target.value)}>{grades.map(g=><option key={g} value={g}>{g}</option>)}</select>
     <input aria-label={labels[1]} className={field+' w-20'} value={section} maxLength={1} onChange={e=>setSection(e.target.value.toUpperCase().replace(/[^A-Z]/g,''))} placeholder="A"/>
     <button type="button" className={secondary} disabled={!section} onClick={()=>{const k=level+'::'+level.replace('Grade ','G')+section;if(!draft.classes.includes(k))selectClass(k);setSection('')}}>{tr('Ajouter la section','Add section')}</button></div>
    </details>
   </fieldset>
   <fieldset><legend className="mb-2 font-bold">{tr('Jours de la semaine','Weekdays')}</legend>
    <div className="flex flex-wrap gap-2">{days.map(day=><button key={day} type="button" className={draft.weekdays.includes(day)?primary:secondary} aria-pressed={draft.weekdays.includes(day)} onClick={()=>setDraft({...draft,weekdays:draft.weekdays.includes(day)?draft.weekdays.filter(d=>d!==day):[...draft.weekdays,day]})}>{dayLabel(day,fr)}</button>)}</div>
    <p className="mt-2 text-xs">{tr('Une séance par jour choisi. Chaque séance peut ensuite être modifiée pour toutes ses classes.','One session per selected day. Edit each session later for all its classes.')}</p>
    {draft.weekdays.some(day=>day==='Saturday'||day==='Sunday')&&<p className="mt-2 text-sm font-bold text-amber-800 dark:text-amber-200">{tr('Ce créneau figurera à l’horaire. Le calendrier scolaire garde la priorité pour les présences du week-end.','The timetable will show this slot. Weekend attendance remains subject to the school calendar.')}</p>}
   </fieldset>
   <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{(['startTime','endTime','period'] as const).map((k,i)=>
    <label key={k} className="min-w-0 font-semibold">{labels[[4,5,3][i]]}<input type={i===2?'number':'time'} min={i===2?1:undefined} max={i===2?20:undefined} className={field+' mt-1 block w-full'} value={draft.row[k]} onChange={e=>patch({[k]:i===2?Number(e.target.value):e.target.value})}/></label>)}</div>
   {!!clashes.length&&<div role="status" className="rounded-xl bg-amber-100 p-3 text-amber-950 dark:bg-amber-950 dark:text-amber-100"><strong>{tr('Chevauchements à vérifier','Review overlaps')}</strong>{clashes.map(x=><p key={x.id}>{dayLabel(x.day,fr)} · {labelOf(keyOf(x))} · {x.startTime}–{x.endTime} · {x.subject} · {x.teacherName}</p>)}</div>}
   {problem&&<p role="alert" className="font-bold text-red-700 dark:text-red-200">{problem}</p>}
   <div className="flex flex-wrap gap-2"><button type="button" className={primary} onClick={applyDraft}>{tr('Appliquer à l’horaire','Apply to timetable')}</button>
    <button type="button" className={secondary} onClick={()=>setDraft(null)}>{tr('Annuler','Cancel')}</button></div>
  </div>}

  <div className="mt-4 flex gap-2 overflow-x-auto pb-2">{classKeys.map(key=><button key={key} type="button" onClick={()=>setActiveClass(key)} className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-bold ${activeClass===key?'bg-kcs-blue-700 text-white':'border border-sky-200 bg-white text-kcs-blue-800 dark:bg-kcs-blue-950 dark:text-sky-100'}`}>{labelOf(key)} <span className="opacity-70">({rows.filter(x=>keyOf(x)===key).length})</span></button>)}</div>
  <div className="mt-3 max-h-[60vh] space-y-2 overflow-y-auto">
   {visible.map(row=><div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-100 bg-white p-3 text-sm text-slate-900 dark:border-kcs-blue-700 dark:bg-kcs-blue-900 dark:text-white">
    <div className="w-36"><strong>{dayLabel(row.day,fr)} · P{row.period}</strong><p>{row.startTime}–{row.endTime}</p></div>
    <div className="min-w-0 flex-1 basis-48 break-words"><strong>{row.subject}</strong><p>{[row.teacherName,row.room].filter(Boolean).join(' · ')}</p>
     {row.sharedId&&<p className="mt-1 font-semibold text-sky-800 dark:text-sky-200">{rows.filter(x=>sameSession(x,row)).map(x=>labelOf(keyOf(x))).join(' + ')}</p>}</div>
    <button type="button" disabled={busy||!!draft} className={secondary} onClick={()=>openDraft(row)}>{tr('Modifier','Edit')}</button>
    <button type="button" disabled={busy||!!draft} className={secondary} aria-label={tr('Retirer la séance','Remove session')+' '+row.subject} onClick={()=>remove(row)}><Trash2 size={16}/></button>
   </div>)}
  </div>

 </section>
 <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/20"><h3 className="flex items-center gap-2 font-black text-kcs-blue-950 dark:text-white"><UsersRound size={20}/>{tr('Passage automatique et décisions manuelles','Automatic promotion and manual decisions')}</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{tr('Seuil automatique : 70 %. Une prévisualisation auditée est obligatoire.','Automatic threshold: 70%. An audited preview is required.')}</p><button type="button" disabled={busy} onClick={preview} className="mt-3 rounded-xl bg-amber-500 px-4 py-2 text-sm font-black text-kcs-blue-950">{tr('Prévisualiser le passage','Preview promotion')}</button>{promotionPlan?<div className="mt-4 max-h-[420px] overflow-auto rounded-xl bg-white dark:bg-kcs-blue-950"><table className="w-full min-w-[760px] text-sm"><thead className="sticky top-0 bg-kcs-blue-900 text-white"><tr><th className="p-3 text-left">{tr('Élève','Learner')}</th><th>{tr('Classe actuelle','Current class')}</th><th>{tr('Moyenne','Average')}</th><th>{tr('Décision calculée','Calculated')}</th><th>{tr('Décision manuelle','Manual decision')}</th></tr></thead><tbody>{promotionPlan.items?.map((item:any)=><tr key={item.studentId} className="border-b dark:border-kcs-blue-800"><td className="p-3 font-bold">{item.studentName}</td><td>{item.fromClassName||'—'}</td><td>{item.averagePercent==null?'—':`${item.averagePercent}%`}</td><td>{item.action} → {item.toClassName||'—'}</td><td><select className={field} value={overrides[item.studentId]||'AUTO'} onChange={e=>setOverrides(c=>({...c,[item.studentId]:e.target.value}))}><option value="AUTO">AUTO</option><option value="PROMOTE">PROMOTE</option><option value="REPEAT">REPEAT</option><option value="GRADUATE">GRADUATE</option></select></td></tr>)}</tbody></table></div>:null}{promotionPlan?<button type="button" disabled={busy} onClick={execute} className="mt-3 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-black text-white">{tr('Exécuter et synchroniser','Execute and synchronize')}</button>:null}</section>
 </div>
}
