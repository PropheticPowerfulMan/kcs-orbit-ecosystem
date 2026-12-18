import SchoolFormDialog from '@/components/shared/SchoolFormDialog'
import { confirmPortalAction } from '@/utils/portalActionDialogs'
import '@/components/shared/TimetableSurfaces.css'
import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, Plus, Save, Trash2, UsersRound } from 'lucide-react'
import { academicCalendarAPI } from '@/services/api'
import { useUIStore } from '@/store/uiStore'

type Row={sharedId?:string;id:string;grade:string;classGroup:string;day:string;period:number;startTime:string;endTime:string;subject:string;teacherName:string;room:string}
const grades=['K3','K4','K5',...Array.from({length:12},(_,i)=>`Grade ${i+1}`)],days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
const emptyRow=(grade='K3',classGroup=''):Row=>({id:crypto.randomUUID(),grade,classGroup,day:'Monday',period:1,startTime:'08:00',endTime:'08:45',subject:'',teacherName:'',room:''})
const keyOf=(row:Pick<Row,'grade'|'classGroup'>)=>`${row.grade}::${row.classGroup.trim().toUpperCase()}`,labelOf=(key:string)=>key.split('::').filter(Boolean).join(' · ')
const field='min-w-0 rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-white'
const dayLabel=(day:string,fr:boolean)=>fr?({Monday:'Lundi',Tuesday:'Mardi',Wednesday:'Mercredi',Thursday:'Jeudi',Friday:'Vendredi',Saturday:'Samedi',Sunday:'Dimanche'} as Record<string,string>)[day]||day:day

type Semester=1|2
type Sheet={rows:Row[];revision:string;dirty:boolean}
type Draft={row:Row;classes:string[];weekdays:string[];editing:boolean;target:Semester}
const semesters:Semester[]=[1,2]
const loadRows=(entries:Row[])=>entries.map(x=>({...x,classGroup:x.classGroup||'',teacherName:x.teacherName||'',room:x.room||''}))
const pack=(semester:Semester,sheet:Sheet)=>({
 semester,revision:sheet.revision,
 entries:sheet.rows.map(({grade,classGroup,day,period,startTime,endTime,subject,teacherName,room,sharedId})=>
  ({grade,classGroup:classGroup||null,day,period,startTime,endTime,subject,teacherName:teacherName||null,room:room||null,sharedId})),
})

// The daily slot and the academic semester have independent ranges.
const dailySlots=Array.from({length:20},(_,index)=>index+1)
const noRows:Row[]=[]

export default function SemesterTimetableManager({academicYear}:{academicYear:string}){
 return <Timetable key={academicYear} academicYear={academicYear}/>
}

function Timetable({academicYear}:{academicYear:string}){
 const language=useUIStore(s=>s.language),fr=language==='fr',tr=(a:string,b:string)=>fr?a:b
 const[semester,setSemester]=useState<Semester>(1),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[activeClass,setActiveClass]=useState('K3::'),[promotionPlan,setPromotionPlan]=useState<any>(null),[overrides,setOverrides]=useState<Record<string,string>>({})
 const [sheets,setSheets]=useState<Partial<Record<Semester,Sheet>>>({})
 const [draft,setDraft]=useState<Draft|null>(null)
 const [removing,setRemoving]=useState<Row|null>(null)
 const [reviewing,setReviewing]=useState(false)
 const [problem,setProblem]=useState(''),[section,setSection]=useState(''),[level,setLevel]=useState('Grade 9')
 const [loadFailed,setLoadFailed]=useState(false),[reload,setReload]=useState(0)
 const current=sheets[semester],rows=current?.rows||noRows,revision=current?.revision
 const target=draft?.target??semester,destination=sheets[target]
 const changed=semesters.filter(n=>sheets[n]?.dirty),dirty=changed.length>0
 const transferring=!!draft?.editing&&target!==semester
 const semesterLabel=(n:Semester)=>tr('Semestre ','Semester ')+n
 const semesterOptions=semesters.map(n=><option key={n} value={n}>{semesterLabel(n)}</option>)
 const retry=()=>{setLoadFailed(false);setReload(n=>n+1)}
 const failText=tr('Chargement impossible. Rechargez avant toute modification.','Loading failed. Retry before making changes.')
 useEffect(()=>{
  if(destination)return
  let active=true
  setLoadFailed(false)
  academicCalendarAPI.schedule(academicYear,target).then(({data})=>{
   if(!active)return
   if(!Array.isArray(data.data)||!data.revision)throw new Error()
   setSheets(prev=>({...prev,[target]:{rows:loadRows(data.data),revision:data.revision,dirty:false}}))
  }).catch(()=>{if(active)setLoadFailed(true)})
  return()=>{active=false}
 },[academicYear,target,destination,reload])

 const classKeys=useMemo(()=>[...new Set(rows.map(keyOf))].sort((a,b)=>{const[ag,as]=a.split('::'),[bg,bs]=b.split('::');return grades.indexOf(ag)-grades.indexOf(bg)||as.localeCompare(bs)}),[rows])
 const visible=useMemo(()=>rows.filter(row=>keyOf(row)===activeClass).sort((a,b)=>days.indexOf(a.day)-days.indexOf(b.day)||a.startTime.localeCompare(b.startTime)||a.period-b.period),[rows,activeClass])
 useEffect(()=>{if(!classKeys.includes(activeClass))setActiveClass(classKeys[0]||'K3::')},[classKeys,activeClass])
 const choices=useMemo(()=>Array.from(new Set([...grades.map(g=>g+'::'),...classKeys,...(destination?.rows.map(keyOf)||[]),...(draft?.classes||[])]))
   .sort((a,b)=>grades.indexOf(a.split('::')[0])-grades.indexOf(b.split('::')[0])||a.localeCompare(b)),[classKeys,draft,destination])
 const sameSession=(a:Row,b:Row)=>b.sharedId?a.sharedId===b.sharedId:a.id===b.id
 const openDraft=(row?:Row)=>{
  const [grade,group]=activeClass.split('::')
  setReviewing(false);setLoadFailed(false)
  setDraft({target:semester,row:row||emptyRow(grade,group),classes:row?rows.filter(x=>sameSession(x,row)).map(keyOf):[activeClass],weekdays:row?[row.day]:[],editing:!!row})
  setLevel(grade);setSection('');setProblem('');setNotice('')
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
 const others=draft&&destination?destination.rows.filter(x=>!draft.editing||transferring||!sameSession(x,draft.row)):[]
 const clashes=draft?others.filter(x=>draft.weekdays.includes(x.day)&&x.startTime<draft.row.endTime&&draft.row.startTime<x.endTime&&draft.classes.some(k=>overlaps(k,keyOf(x)))):[]
 const applyDraft=()=>{
  if(!draft||!current||!destination)return
  const {row,classes,weekdays}=draft
  setProblem('')
  if(!dailySlots.includes(row.period)||!classes.length||!weekdays.length||row.subject.trim().length<2||!row.teacherName.trim()||!row.startTime||!row.endTime||row.endTime<=row.startTime)
   return setProblem(tr('Sélectionnez les classes et les jours, puis vérifiez le cours, l’enseignant et les heures.','Choose classes and days, then check the subject, teacher and times.'))
  const collision=others.find(x=>weekdays.includes(x.day)&&x.startTime<row.endTime&&row.startTime<x.endTime&&x.teacherName.trim().toLowerCase()===row.teacherName.trim().toLowerCase())
  if(collision)return setProblem(tr('Cet enseignant a déjà un cours à cette heure. Modifiez la séance existante pour regrouper les classes.','This teacher already has a lesson at this time. Edit the existing session to combine classes.')+' '+collision.subject+' · '+labelOf(keyOf(collision)))
  const occupied=others.find(x=>weekdays.includes(x.day)&&classes.includes(keyOf(x))&&x.period===row.period&&(x.endTime<=row.startTime||row.endTime<=x.startTime))
  if(occupied)return setProblem([labelOf(keyOf(occupied)),dayLabel(occupied.day,fr),occupied.subject,occupied.startTime+'–'+occupied.endTime].join(' · ')+' — '+tr('Ce numéro de créneau est déjà utilisé. Choisissez un autre numéro.','This daily slot number is already used. Choose another number.'))
  const next=[...others]
  for(const day of weekdays){
   const preserve=draft.editing&&!transferring&&day===row.day
   const sharedId=preserve&&row.sharedId?row.sharedId:classes.length>1||clashes.some(x=>x.day===day)?crypto.randomUUID():undefined
   for(const key of classes){
    const [grade,classGroup]=key.split('::')
    next.push({...row,id:crypto.randomUUID(),sharedId,grade,classGroup,day,subject:row.subject.trim(),teacherName:row.teacherName.trim(),room:row.room.trim()})
   }
  }
  if(!reviewing&&(transferring||clashes.length)){setReviewing(true);return}
  const updated={...sheets,[target]:{...destination,rows:next,dirty:true}}
  if(transferring)updated[semester]={...current,rows:rows.filter(x=>!sameSession(x,row)),dirty:true}
  setSheets(updated);setSemester(target);setActiveClass(classes.includes(activeClass)?activeClass:classes[0])
  setDraft(null);setReviewing(false);setNotice('')
 }
 const confirmRemoval=()=>{
  if(!removing||!current||busy)return
  setSheets({...sheets,[semester]:{...current,rows:rows.filter(x=>!sameSession(x,removing)),dirty:true}})
  setRemoving(null);setNotice('')
 }
 const publish=async()=>{
  if(!revision||draft||removing||!dirty||busy)return
  const pending=changed.map(n=>pack(n,sheets[n]!))
  if(pending.length===2&&semester===2)pending.reverse()
  const empty=pending.filter(sheet=>!sheet.entries.length).map(s=>semesterLabel(s.semester)).join(' + ')
  if(empty&&!await confirmPortalAction(empty+' · '+tr('Confirmer la publication d’un horaire vide ?','Publish an empty timetable?')))return
  setBusy(true);setNotice('')
  try{
   const payload=pending.length===2?{semesters:pending}:{...pending[0]}
   const {data}=await academicCalendarAPI.publishSchedule({academicYear,...payload})
   if(pending[0].semester===semester){
    setSheets({[semester]:{rows:loadRows(data.data),revision:data.revision,dirty:false}})
   }else setSheets({})
   setNotice(tr('Horaire publié pour les classes et les enseignants.','Timetable published for classes and teachers.'))
  }catch(error:any){setNotice(error?.response?.data?.message||tr('Publication impossible.','Publication failed.'))}finally{setBusy(false)}
 }

 const preview=async()=>{setBusy(true);try{const{data}=await academicCalendarAPI.previewPromotion({effectiveDate:new Date().toISOString(),passThreshold:70});setPromotionPlan(data.plan);setNotice('')}catch(error:any){setNotice(error?.response?.data?.message||tr('Prévisualisation impossible.','Preview failed.'))}finally{setBusy(false)}}
 const execute=async()=>{if(!promotionPlan||!await confirmPortalAction(tr('Confirmer ce passage de classe audité ?','Confirm this audited class promotion?')))return;setBusy(true);try{const decisions=Object.entries(overrides).filter(([,v])=>v!=='AUTO').map(([studentId,decision])=>({studentId,decision,reason:'Manual Super Administrator decision from Nexus'}));const{data}=await academicCalendarAPI.runPromotion({effectiveDate:new Date().toISOString(),passThreshold:70,force:true,overrides:decisions});setPromotionPlan(data.plan);setNotice(tr('Passage exécuté et synchronisé par Orbit.','Promotion executed and synchronized by Orbit.'))}catch(error:any){setNotice(error?.response?.data?.message||tr('Exécution impossible.','Execution failed.'))}finally{setBusy(false)}}
 const labels=[tr('Classe','Class'),tr('Section','Section'),tr('Jour','Day'),tr('N° du créneau dans la journée','Time slot number for the day'),tr('Début','Start'),tr('Fin','End'),tr('Matière / cours','Subject / course'),tr("Nom complet de l'enseignant",'Teacher full name'),tr('Salle','Room')]
 const btn='inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold disabled:opacity-50',primary=btn+' border-kcs-blue-700 bg-kcs-blue-700 text-white dark:border-sky-300 dark:bg-sky-200 dark:text-slate-950',secondary=btn+' border-sky-200 bg-white text-sky-900 dark:border-kcs-blue-600 dark:bg-kcs-blue-900 dark:text-white'
 const slotLabel=(n:number)=>tr('Créneau ','Slot ')+n
 const cancel=tr('Annuler','Cancel')
 const showSlot=(row:Row)=>[dayLabel(row.day,fr),slotLabel(row.period),row.startTime+'–'+row.endTime].join(' · ')
 return <div className="mt-6 space-y-5"><section className="nexus-timetable-editor rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-kcs-blue-700 dark:bg-kcs-blue-900/50">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><h3 className="flex items-center gap-2 font-black text-kcs-blue-950 dark:text-white"><CalendarClock size={20}/>{tr('Horaire semestriel officiel','Official semester timetable')}</h3>
    <p className="mt-1 text-sm">{tr('Choisissez le semestre de l’année scolaire, puis la classe. Les créneaux sont numérotés à partir de 1 chaque jour.','Choose the school semester, then the class. Time slot numbers restart at 1 each day.')}</p>
   </div>
   <label className="text-xs font-bold">{tr('Semestre','Semester')}
    <select className={field+' mt-1 block'} disabled={busy||!!draft||!!removing} value={semester} onChange={e=>{
     setSemester(Number(e.target.value) as Semester);setLoadFailed(false);setNotice('')
     if(!dirty)setSheets({})
    }}>{semesterOptions}</select>
   </label>
  </div>
  <div className="mt-4 flex flex-wrap items-center gap-3">
   <button type="button" disabled={busy||!!draft||!revision} onClick={()=>openDraft()} className={primary}><Plus size={17}/>{tr('Ajouter un cours · une ou plusieurs classes','Add lesson · one or more classes')}</button>
   <button type="button" disabled={busy||!revision||!dirty||!!draft} onClick={publish} className={primary}><Save size={16}/>{changed.length===2?tr('Publier les deux semestres','Publish both semesters'):tr('Publier l’horaire','Publish timetable')}</button>
   {dirty&&<span className="text-sm font-bold text-amber-800 dark:text-amber-200">{tr('Modifications non publiées' ,'Unpublished changes')} · {changed.map(semesterLabel).join(' + ')}</span>}
   {(!revision||dirty)&&<button type="button" disabled={busy} className={secondary} onClick={async()=>{if(!dirty||await confirmPortalAction(tr('Abandonner les modifications locales ?','Discard local changes?'))){setSheets({});setNotice('');retry()}}}>{tr('Recharger','Reload')}</button>}
  </div>
  {notice&&<p role="status" className="mt-3 rounded-xl bg-sky-100 p-3 text-sm font-bold text-sky-950 dark:bg-kcs-blue-800 dark:text-white">{notice}</p>}
  {!current&&<p role="status" className="mt-3 text-sm">{loadFailed?failText:tr('Chargement de l’horaire…','Loading timetable…')}</p>}
  {draft&&<SchoolFormDialog open onClose={()=>setDraft(null)}
   title={reviewing?tr('Vérifier la modification','Review changes'):draft.editing?tr('Modifier la séance','Edit session'):tr('Nouveau cours','New lesson')}
   description={[academicYear,semesterLabel(target),tr('Classes sélectionnées','Selected classes')+' · '+draft.classes.length].join('  /  ')}
   footer={<>
    {problem&&<p role="alert" className="basis-full text-sm font-bold text-red-800 dark:text-red-200">{problem}</p>}
    <button type="button" className="btn-secondary" onClick={()=>reviewing?setReviewing(false):setDraft(null)}>{reviewing?tr('Retour','Back'):cancel}</button>
    <button type="button" className="btn-primary" disabled={!destination} onClick={applyDraft}>{reviewing?tr('Confirmer','Confirm'):tr('Appliquer à l’horaire','Apply to timetable')}</button>
   </>}>
   <div data-semester-dialog className="space-y-4 break-words text-sm">
   {reviewing?<div className="space-y-2">
    <strong className="text-lg">{draft.row.subject} · {draft.row.teacherName}</strong>
    <p>{draft.classes.map(labelOf).join(' + ')}</p>
    <p>{draft.weekdays.map(d=>dayLabel(d,fr)).join(', ')} · {slotLabel(draft.row.period)} · {draft.row.startTime}–{draft.row.endTime}</p>
    {transferring&&<p className="font-bold">{semesterLabel(semester)} → {semesterLabel(target)}. {tr('Déplacer cette séance ? À la publication, elle sera retirée du semestre d’origine pour toutes ses classes.','Move this session? Publishing will remove it from the original semester for all its classes.')}</p>}
    {!!clashes.length&&<p className="font-bold">{tr('Conserver les cours qui se chevauchent en parallèle ?','Keep the overlapping classes in parallel?')}</p>}
   </div>:<>
   <div className="grid gap-3 sm:grid-cols-3">{(['subject','teacherName','room'] as const).map((k,i)=>
    <label className="min-w-0 font-semibold" key={k}>{labels[6+i]}<input className={field+' mt-1 block w-full'} maxLength={[160,180,80][i]} value={draft.row[k]} onChange={e=>patch({[k]:e.target.value})} placeholder={['Drama',tr('Nom officiel','Registered name'),'B12'][i]}/></label>)}</div>
   <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    <label className="col-span-2 min-w-0 font-semibold sm:col-span-1">{tr('Semestre','Semester')}
     <select className={field+' mt-1 block w-full'} value={target} onChange={e=>{setProblem('');setLoadFailed(false);setDraft({...draft,target:Number(e.target.value) as Semester})}}>{semesterOptions}</select>
    </label>
    <label className="col-span-2 min-w-0 font-semibold sm:col-span-1">{labels[3]}
     <select className={field+' mt-1 block w-full'} aria-describedby="slot-help" value={draft.row.period} onChange={e=>patch({period:Number(e.target.value)})}>
      {dailySlots.map(n=><option key={n} value={n}>{slotLabel(n)}</option>)}
     </select>
    </label>
    {(['startTime','endTime'] as const).map((k,i)=><label key={k} className="min-w-0 font-semibold">{labels[4+i]}
     <input type="time" className={field+' mt-1 block w-full'} value={draft.row[k]} onChange={e=>patch({[k]:e.target.value})}/>
    </label>)}
   </div>
   <p id="slot-help" className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-3">{tr(
    'Le semestre détermine la moitié de l’année où le cours est donné. Le créneau indique sa place dans la journée. Par exemple, pour le 3ᵉ cours du lundi au 2ᵉ semestre, choisissez « Semestre 2 » et « Créneau 3 ». Indiquez les heures exactes pour les jours choisis.',
    'The semester tells you which half of the school year the lesson belongs to. The slot is its position in the day. For the third lesson on Monday in the second semester, select Semester 2 and Slot 3. Enter the exact times for the selected days.')}</p>
   {!destination&&<p role="status">{loadFailed?<>{failText} <button type="button" className={secondary} onClick={retry}>{tr('Réessayer','Retry')}</button></>:tr('Chargement de l’horaire…','Loading timetable…')}</p>}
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
   </>}
   {!!clashes.length&&<div role="status" className="rounded-xl bg-amber-100 p-3 text-amber-950 dark:bg-amber-950 dark:text-amber-100"><strong>{tr('Chevauchements à vérifier','Review overlaps')}</strong>{clashes.map(x=><p key={x.id}>{dayLabel(x.day,fr)} · {labelOf(keyOf(x))} · {x.startTime}–{x.endTime} · {x.subject} · {x.teacherName}</p>)}</div>}
   </div>
  </SchoolFormDialog>}

  {removing&&<SchoolFormDialog open onClose={()=>setRemoving(null)}
   title={tr('Supprimer cette séance ?','Delete this session?')}
   description={academicYear+' · '+semesterLabel(semester)}
   footer={<>
    <button type="button" className="btn-secondary" onClick={()=>setRemoving(null)}>{cancel}</button>
    <button type="button" className={btn+' border-red-800 bg-red-700 text-white'} onClick={confirmRemoval}><Trash2 size={16}/>{tr('Confirmer la suppression','Confirm deletion')}</button>
   </>}>
    <div data-session-removal className="space-y-3 break-words">
     <h3 className="text-lg font-bold">{removing.subject}</h3>
     <p>{[removing.teacherName,removing.room].filter(Boolean).join(' · ')}</p>
     <p className="font-bold">{showSlot(removing)}</p>
     <p>{tr('Classes concernées','Affected classes')} · {rows.filter(x=>sameSession(x,removing)).map(x=>labelOf(keyOf(x))).join(' + ')}</p>
     <p className="rounded-xl border border-red-400/50 bg-red-400/10 p-3 text-sm">{tr(
      'La suppression s’appliquera à toutes ces classes pour ce jour uniquement. Elle prendra effet après publication de l’horaire.',
      'Deletion applies to all these classes on this day only. It takes effect when you publish the timetable.')}</p>
    </div>
  </SchoolFormDialog>}
  <div className="mt-4 flex gap-2 overflow-x-auto pb-2">{classKeys.map(key=><button key={key} type="button" onClick={()=>setActiveClass(key)} className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-bold ${activeClass===key?'bg-kcs-blue-700 text-white':'border border-sky-200 bg-white text-kcs-blue-800 dark:bg-kcs-blue-950 dark:text-sky-100'}`}>{labelOf(key)} <span className="opacity-70">({rows.filter(x=>keyOf(x)===key).length})</span></button>)}</div>
  <div className="mt-3 max-h-[60vh] space-y-2 overflow-y-auto">
   {visible.map(row=><div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-100 bg-white p-3 text-sm text-slate-900 dark:border-kcs-blue-700 dark:bg-kcs-blue-900 dark:text-white">
    <div className="w-48"><strong>{dayLabel(row.day,fr)} · {slotLabel(row.period)}</strong><p>{row.startTime}–{row.endTime}</p></div>
    <div className="min-w-0 flex-1 basis-48 break-words"><strong>{row.subject}</strong><p>{[row.teacherName,row.room].filter(Boolean).join(' · ')}</p>
     {row.sharedId&&<p className="mt-1 font-semibold text-sky-800 dark:text-sky-200">{rows.filter(x=>sameSession(x,row)).map(x=>labelOf(keyOf(x))).join(' + ')}</p>}</div>
    <button type="button" disabled={busy||!!draft} className={secondary} onClick={()=>openDraft(row)}>{tr('Modifier','Edit')}</button>
    <button type="button" disabled={busy||!!draft} className={secondary} aria-label={tr('Supprimer la séance','Delete session')+' '+row.subject} onClick={()=>setRemoving(row)}><Trash2 size={16}/>{tr('Supprimer','Delete')}</button>
   </div>)}
  </div>

 </section>
 <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/20"><h3 className="flex items-center gap-2 font-black text-kcs-blue-950 dark:text-white"><UsersRound size={20}/>{tr('Passage automatique et décisions manuelles','Automatic promotion and manual decisions')}</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{tr('Seuil automatique : 70 %. Une prévisualisation auditée est obligatoire.','Automatic threshold: 70%. An audited preview is required.')}</p><button type="button" disabled={busy} onClick={preview} className="mt-3 rounded-xl bg-amber-500 px-4 py-2 text-sm font-black text-kcs-blue-950">{tr('Prévisualiser le passage','Preview promotion')}</button>{promotionPlan?<div className="mt-4 max-h-[420px] overflow-auto rounded-xl bg-white dark:bg-kcs-blue-950"><table data-promotion-preview="" className="w-full min-w-[860px] table-fixed text-sm"><colgroup><col style={{width:"26%"}}/><col style={{width:"16%"}}/><col style={{width:"12%"}}/><col style={{width:"24%"}}/><col style={{width:"22%"}}/></colgroup><thead className="sticky top-0 bg-kcs-blue-900 text-white"><tr><th scope="col" className="!px-3 !py-3 align-middle whitespace-normal break-words !text-left">{tr('Élève','Learner')}</th><th scope="col" className="!px-3 !py-3 align-middle whitespace-normal break-words !text-left">{tr('Classe actuelle','Current class')}</th><th scope="col" className="!px-3 !py-3 align-middle whitespace-normal break-words tabular-nums !text-center">{tr('Moyenne','Average')}</th><th scope="col" className="!px-3 !py-3 align-middle whitespace-normal break-words !text-left">{tr('Décision calculée','Calculated')}</th><th scope="col" className="!px-3 !py-3 align-middle whitespace-normal break-words !text-left">{tr('Décision manuelle','Manual decision')}</th></tr></thead><tbody>{promotionPlan.items?.map((item:any)=><tr key={item.studentId} className="border-b dark:border-kcs-blue-800"><td className="!px-3 !py-3 align-middle whitespace-normal break-words font-bold !text-left">{item.studentName}</td><td className="!px-3 !py-3 align-middle whitespace-normal break-words !text-left">{item.fromClassName||'—'}</td><td className="!px-3 !py-3 align-middle whitespace-normal break-words tabular-nums !text-center">{item.averagePercent==null?'—':`${item.averagePercent}%`}</td><td className="!px-3 !py-3 align-middle whitespace-normal break-words !text-left">{item.action} → {item.toClassName||'—'}</td><td className="!px-3 !py-3 align-middle whitespace-normal break-words !text-left"><select className={field+' w-full'} aria-label={tr('Décision manuelle','Manual decision')+' · '+item.studentName} value={overrides[item.studentId]||'AUTO'} onChange={e=>setOverrides(c=>({...c,[item.studentId]:e.target.value}))}><option value="AUTO">AUTO</option><option value="PROMOTE">PROMOTE</option><option value="REPEAT">REPEAT</option><option value="GRADUATE">GRADUATE</option></select></td></tr>)}</tbody></table></div>:null}{promotionPlan?<button type="button" disabled={busy} onClick={execute} className="mt-3 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-black text-white">{tr('Exécuter et synchroniser','Execute and synchronize')}</button>:null}</section>
 </div>
}
