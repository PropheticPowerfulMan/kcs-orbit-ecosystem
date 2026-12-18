import PortableBackup,{type Portable} from './PortableBackup'
import {useEffect,useRef,useState} from 'react'
import {Activity, Archive, HardDrive, RefreshCw, ShieldCheck, DatabaseBackup, Cloud, Server, Trash2} from 'lucide-react'
import {api} from '@/services/api'
import {useUIStore} from '@/store/uiStore'
import SchoolFormDialog from '@/components/shared/SchoolFormDialog'
import './ServerConsole.css'

type JobId='backup'|'mirror'|'drill'|'asset'
type Action=JobId|'clean'
type Metric='cpu'|'ram'|'disk'
type Point=Record<Metric,number>&{at:number}
type Snapshot=Point&{
 total:number;free:number;memory:number;drive:boolean;db:number;volumes:number
 history:Point[];services:{name:string;state:string;health:string}[]
 jobs:{id:JobId;state:string;result:string;next:number;enabled:boolean;completed:number}[]
 points:number[];events:{at:number;action:Action;result:string;bytes?:number}[]
 alerts:string[];verified:number;portable?:Portable
}
type Preview={nonce:string;count:number;bytes:number;expires:number}
const config={headers:{'x-silent-feedback':'true'},timeout:30000}
const healthy=(s:Snapshot['services'][number])=>s.state==='running'&&['healthy',''].includes(s.health)

export default function ServerConsole(){
 const fr=useUIStore(s=>s.language)==='fr',tr=(a:string,b:string)=>fr?a:b
 const [data,setData]=useState<Snapshot>(),[error,setError]=useState(false),[busy,setBusy]=useState(false)
 const [page,setPage]=useState<'health'|'backups'|'cache'>('health'),[metric,setMetric]=useState<Metric>('disk')
 const [step,setStep]=useState<Action>(),[word,setWord]=useState(''),[preview,setPreview]=useState<Preview>()
 const [message,setMessage]=useState(''),[tick,setTick]=useState(0),[issues,setIssues]=useState(false)
 const locked=useRef(false)
 const [cooling,setCooling]=useState(false)
 useEffect(()=>{
  if(!cooling)return
  const timer=setTimeout(()=>setCooling(false),60000)
  return()=>clearTimeout(timer)
 },[cooling])
 useEffect(()=>{
  if(!preview?.count)return
  const timer=setTimeout(()=>{
   setPreview(undefined)
   setStep(current=>current==='clean'?undefined:current)
   setMessage(tr('Analyse expirée. Relancez une analyse avant le nettoyage.','Preview expired. Analyze again before cleanup.'))
  },Math.max(0,preview.expires-Date.now()))
  return()=>clearTimeout(timer)
 },[preview,fr])
 const locale=fr?'fr-FR':'en-GB'
 const time=(v:number,short=false)=>v?new Intl.DateTimeFormat(locale,{timeZone:'Africa/Kinshasa',day:short?undefined:'numeric',month:short?undefined:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(v*1000)):tr('Indisponible','Unavailable')
 const size=(n:number)=>new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(n/1024**3)+tr(' Gio',' GiB')
 const amount=(n:number)=>n>=1024**3?size(n):new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(n/1024**2)+tr(' Mio',' MiB')
 const labels={cpu:tr('Processeur','CPU'),ram:tr('Mémoire','Memory'),disk:tr('Disque','Disk')}
 const jobs={
  backup:tr('Sauvegarde locale sur le VPS','Local VPS backup'),asset:tr('Patrimoine • copie dédiée','Assets • dedicated copy'),
  mirror:tr('Copie Google Drive','Google Drive copy'),drill:tr('Test de restauration isolé','Isolated recovery test'),
  clean:tr('Nettoyage des caches','Cache cleanup')
 }
 const help={
  backup:tr('Créer un point de restauration chiffré supplémentaire.','Create an additional encrypted recovery point.'),
  asset:tr('Exécuter la sauvegarde dédiée à Orbit Sentinel.','Run the dedicated Orbit Sentinel backup.'),
  mirror:tr('Copier le dernier point local sur le Drive configuré et vérifier la copie.','Copy the latest local snapshot to the configured Drive and verify the copy.'),
  drill:tr('Restaurer une copie de test hors production. Les données en service restent intactes.','Test recovery in isolation. Live data stays intact.'),
  clean:tr('Seuls les caches listés par l’analyse seront revérifiés puis libérés si toujours inutilisés.','Only caches in this preview will be rechecked and cleared if still unused.')
 }
 useEffect(()=>{
  let current=true,pending=false
  const refresh=async()=>{
   if(document.hidden||pending)return
   pending=true
   try{
    const response=await api.get('/server-console',config)
    if(current){setData(response.data.data);setError(false)}
   }catch{if(current)setError(true)}
   finally{pending=false}
  }
  void refresh()
  const timer=setInterval(refresh,60000)
  document.addEventListener('visibilitychange',refresh)
  return()=>{current=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[tick])
 const stale=error||!data||!Number.isFinite(data.at)||Math.abs(Date.now()/1000-data.at)>180
 const active=data?.jobs.some(j=>['active','activating','deactivating'].includes(j.state))
 const exporting=data?.portable?.state==='running'
 const blocked=busy||stale||!!active||exporting||cooling
 const last=data?.jobs.find(job=>job.id==='backup')?.completed
 const recent=!!last&&last<=Date.now()/1000&&Date.now()/1000-last<8*3600
 const exportBlocked=!recent||!data||data.free<10*1024**3
 const unsafeCleanup=!recent||!data||!data.services.length||!data.services.every(healthy)||data.alerts.some(a=>['INTEGRITY','SNAPSHOT_MISSING','SERVICE_MISSING'].includes(a))
 const disallowed=(action:Action)=>blocked||(action==='clean'?unsafeCleanup||!preview?.count||Date.now()>=preview.expires:(!data||data.free<5*1024**3||((action==='mirror'||action==='drill')&&!last)||(action==='mirror'&&!data.drive)))
 const command=async(action:Action|'preview')=>{
  if(locked.current||blocked||!data||Math.abs(Date.now()/1000-data.at)>180)return
  if(action!=='preview'&&(disallowed(action)||word.trim()!==required))return
  locked.current=true
  setBusy(true);setMessage('')
  try{
   if(action==='preview'){
    setPreview(undefined)
    const res=await api.post('/server-console/preview',{},config)
    setPreview({...res.data.data,expires:Date.now()+145000})
   }else{
    if(word.trim()!==required)return
    const res=await api.post('/server-console/action',{action,confirmation:word.trim(),nonce:action==='clean'?preview?.nonce:undefined},config)
    setCooling(true)
    setMessage(action==='clean'?tr('Espace libéré selon le moteur de cache','Cache space reclaimed')+' · '+amount(res.data.data.bytes):
     tr('Demande transmise. Vérifiez le prochain relevé pour confirmer la fin du traitement.','Request submitted. Check the next reading for completion.'))
   }
  }catch{
   setMessage(tr('Opération non confirmée. Vérifiez le dernier relevé et l’historique avant de réessayer.','Operation unconfirmed. Check the latest reading and history before retrying.'))
  }finally{
   if(action!=='preview'){setStep(undefined);setWord('');setPreview(undefined)}
   locked.current=false;setTick(x=>x+1);setBusy(false)
  }
 }
 const required=fr?'CONFIRMER':'CONFIRM'
 const ok=data?.services.filter(healthy).length??0
 const values=data?.history||[]
 const details=data?{disk:size(data.free)+tr(' libres sur ',' free of ')+size(data.total),ram:size(data.memory),cpu:tr('Utilisation du serveur','Host utilization')}:null
 const next=(a:Action)=>{setWord('');setStep(a)}
 return <div className="vps-console" data-vps-console>
  <div className="vc-banner">
   <div><small>KCS ORBIT · {tr('Superadministration','Super Administration')}</small>
    <h2><Server size={25}/>{tr('VPS et écosystème','VPS & ecosystem')}</h2>
    <span>{data?time(data.at)+' · Kinshasa · '+tr('Relevé chaque minute','One-minute samples'):tr('Supervision du serveur','Server monitoring')}</span></div>
   <button type="button" onClick={()=>setTick(x=>x+1)}><RefreshCw size={16}/>{tr('Actualiser','Refresh')}</button>
  </div>
  {stale&&<p role="status">{error||data?tr('Mesures indisponibles ou trop anciennes. Actions suspendues.','Metrics unavailable or stale. Actions paused.'):tr('Lecture du dernier relevé…','Loading latest reading…')}</p>}
  {data&&details&&<>
   <div className="vc-grid">
    {(['disk','ram','cpu'] as const).map(k=><button type="button" key={k} aria-pressed={page==='health'&&metric===k} onClick={()=>{setMetric(k);setPage('health')}}>
     <span>{labels[k]}</span><strong>{data[k]}%</strong>
     <progress max="100" value={data[k]} aria-label={labels[k]} data-risk={data[k]>=90?'high':data[k]>=75?'watch':'ok'}/>
     <small>{details[k]}</small></button>)}
    <button type="button" onClick={()=>{setIssues(ok!==data.services.length);setPage('health')}}>
     <span>{tr('Services en production','Production services')}</span><strong>{ok} / {data.services.length}</strong>
     <small>{ok===data.services.length?tr('Tous en service','All running'):tr('Voir les incidents','Review incidents')}</small>
    </button>
   </div>
   <nav className="vc-actions">
    <button type="button" aria-pressed={page==='health'} onClick={()=>setPage('health')}><Activity size={16}/>{tr('Supervision','Monitoring')}</button>
    <button type="button" aria-pressed={page==='backups'} onClick={()=>setPage('backups')}><Archive size={16}/>{tr('Sauvegardes','Backups')}</button>
    <button type="button" aria-pressed={page==='cache'} onClick={()=>setPage('cache')}><HardDrive size={16}/>{tr('Nettoyage prudent','Safe cleanup')}</button>
   </nav>
   {message&&<p role="status">{message}</p>}
   {cooling&&<p role="status">{tr('Patientez une minute avant une autre opération. Vous pouvez actualiser le suivi.','Wait one minute before another action. You can refresh the status.')}</p>}
   {exporting&&<p role="status">{tr('Copie chiffrée en préparation. Autres opérations suspendues.','Encrypted copy in progress. Other operations paused.')}</p>}
   {data.free<5*1024**3&&<p className="vc-warning">{tr('Moins de 5 Gio libres. Sauvegardes manuelles suspendues.','Less than 5 GiB free. Manual backups paused.')}</p>}
   {active&&<p role="status">{tr('Tâche de sauvegarde en cours.','A recovery task is running.')}</p>}
   {page==='health'&&<>
    <section>
     <h3>{labels[metric]} · {tr('Dernières 24 heures','Last 24 hours')}</h3>
     {values.length<2?<p>{tr('Le graphique apparaîtra au deuxième relevé.','The chart starts with the second reading.')}</p>:
     <><svg className="vc-chart" viewBox="0 0 600 110" preserveAspectRatio="none" role="img" aria-label={labels[metric]+' · 0–100%'}>
      {[5,30,55,80,105].map(y=><path key={y} d={'M0 '+y+' H600'} stroke="currentColor" opacity=".14"/>)}
      <polyline fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" points={values.map(v=>(600*(v.at-values[0].at)/Math.max(1,values[values.length-1].at-values[0].at))+','+(105-v[metric])).join(' ')}/>
     </svg>
     <div className="vc-line"><span>{time(values[0].at)}</span><strong>Max · {Math.max(...values.map(v=>v[metric]))}%</strong><span>{time(data.at)}</span></div></>}
    </section>
    <section>
     <div className="vc-line"><h3>{tr('État des services','Service status')}</h3><button type="button" aria-pressed={issues} onClick={()=>setIssues(!issues)}>{issues?tr('Tous les services','All services'):tr('Incidents uniquement','Issues only')}</button></div>
     <div className="vc-services">{data.services.filter(s=>!issues||!healthy(s)).map(s=><div key={s.name}><span>{s.name}</span><b data-ok={healthy(s)}>{healthy(s)?s.health?tr('Vérifié','Healthy'):tr('En marche','Running'):s.health||s.state}</b></div>)}</div>
     {issues&&ok===data.services.length&&<p>{tr('Aucun incident signalé.','No issues reported.')}</p>}
    </section>
   </>}
   {page==='backups'&&<>
    <section><h3><DatabaseBackup size={21}/>{tr('Protection des données','Data protection')}</h3>
     <p>{data.db} {tr('bases de données','databases')} · {data.volumes} volumes · {tr('Les exécutions manuelles conservent la programmation automatique.','Manual runs keep the automatic schedule unchanged.')}</p>
     <p><Cloud size={18}/> Google Drive · {data.drive?tr('Configuré','Configured'):tr('En attente de configuration','Awaiting configuration')}</p>
     {!!data.verified&&<small>{tr('Dernier contrôle intégral à distance','Last full remote check')} · {time(data.verified)}</small>}
     {data.alerts.map(a=><p key={a} className="vc-warning">{tr('Contrôle à vérifier','Check required')} · {a}</p>)}
    </section>
    <section><details><summary>{tr('Comment fonctionnent les sauvegardes ?','How do backups work?')}</summary>
     <p>{tr('Le VPS crée automatiquement une sauvegarde locale chiffrée toutes les six heures. Lancer maintenant ajoute une exécution. Vérifiez ensuite la date du dernier succès. L’historique des demandes indique le lancement et les cartes indiquent le résultat.','The VPS automatically creates an encrypted local backup every six hours. Run now adds a manual run. Check the last successful timestamp. The request log shows submissions and the cards show results.')}</p>
     <p>{tr('La copie locale partage le disque du serveur. Conservez aussi une copie hors site. Google Drive sera activé après autorisation du compte de l’école. Le test de restauration vérifie une copie isolée. Le patrimoine a aussi sa propre sauvegarde automatique.','The local copy shares the server disk. Keep a copy off-site too. Google Drive becomes available once authorized by the school. Recovery tests use an isolated copy. Assets also have a dedicated automatic backup.')}</p>
    </details></section>
    {exportBlocked&&!exporting&&data.portable?.state!=='ready'&&<p className="vc-warning">{tr('Pour créer une copie, prévoyez 10 Gio libres et une sauvegarde locale de moins de 8 h.','Creating a copy requires 10 GiB free and a local backup less than 8 hours old.')}</p>}
    <PortableBackup info={data.portable} disabled={!!blocked||exportBlocked} fr={fr} refresh={submitted=>{if(submitted)setCooling(true);setTick(n=>n+1)}}/>
    <div className="vc-jobs">{data.jobs.map(j=><section key={j.id}>
     <h3>{jobs[j.id]}</h3>
     <b data-ok={j.enabled&&j.result==='success'&&!!j.completed}>{!j.enabled?tr('Planification inactive','Schedule inactive'):j.state==='activating'?tr('En cours','Running'):j.id==='mirror'&&!data.drive?tr('Non configuré','Not configured'):j.result!=='success'?tr('Dernière tentative en échec','Last attempt failed'):j.completed?tr('Dernière exécution réussie','Last run successful'):tr('À vérifier','Check required')}</b>
     <p>{tr('Dernier succès','Last success')} · {time(j.completed)}<br/>{tr('Prochain passage','Next run')} · {time(j.next)}</p>
     <button type="button" disabled={disallowed(j.id)} onClick={()=>next(j.id)}>{tr('Lancer maintenant','Run now')}</button>
    </section>)}</div>
    <section><details><summary>{tr('Points de restauration locaux','Local recovery points')} · {data.points.length}</summary>
     <p>{tr('La restauration réelle est une opération distincte pour protéger les données en service.','Live recovery is a separate procedure to protect current records.')}</p>
     <ul>{data.points.map(t=><li key={t}>{time(t)}</li>)}</ul>
    </details></section>
   </>}
   {page==='cache'&&<section>
    <h3><ShieldCheck size={21}/>{tr('Caches de compilation inutilisés','Unused build caches')}</h3>
    <p>{tr('L’analyse ne supprime rien. Elle recherche les caches non partagés, inutilisés depuis au moins 14 jours. Les données, sauvegardes, volumes, images et versions de secours sont exclus.','Analysis deletes nothing. It checks for unshared build caches unused for 14 days or more. Data, backups, volumes, images and rollback versions are excluded.')}</p>
    <div className="vc-actions"><button type="button" disabled={blocked} onClick={()=>command('preview')}>{tr('Analyser sans supprimer','Analyze without deleting')}</button>
     {preview&&<strong>{preview.count} · {amount(preview.bytes)} {tr('récupérables au maximum','maximum recoverable')}</strong>}
      {unsafeCleanup&&<p className="vc-warning">{tr('Nettoyage suspendu. Vérifiez les services et la sauvegarde de moins de 8 h.','Cleanup paused. Check service health and a backup less than 8 hours old.')}</p>}
     {!!preview?.count&&<button type="button" className="vc-risk" disabled={disallowed('clean')} onClick={()=>next('clean')}><Trash2 size={16}/>{tr('Examiner le nettoyage','Review cleanup')}</button>}</div>
    {preview?.count===0&&<p>{tr('Aucun cache admissible. Rien à supprimer.','No eligible cache. Nothing to delete.')}</p>}
   </section>}
   <section><h3>{tr('Historique des demandes','Request history')}</h3>
    {!data.events.length&&<p>{tr('Aucune action manuelle enregistrée.','No manual requests recorded.')}</p>}
    {data.events.map((e,i)=><div className="vc-line" key={i}><span>{time(e.at)}</span><strong>{jobs[e.action]}</strong><span>{e.result==='queued'?tr('Demandée','Requested'):e.result==='done'?amount(e.bytes||0):tr('À vérifier','Check required')}</span></div>)}
   </section>
   {step&&<SchoolFormDialog open busy={busy} title={jobs[step]} onClose={()=>setStep(undefined)} footer={<>
    <button type="button" className="btn-secondary" disabled={busy} onClick={()=>setStep(undefined)}>{tr('Annuler','Cancel')}</button>
    <button type="button" className="btn-primary" disabled={disallowed(step)||word.trim()!==required} onClick={()=>command(step)}>{tr('Confirmer','Confirm')}</button>
   </>}>
    <p className="mb-4 font-semibold">{help[step]} {step==='clean'&&preview&&<strong>{preview.count} · {amount(preview.bytes)}</strong>}</p>
    <label>{tr('Saisissez','Type')} <strong>{required}</strong>
     <input autoComplete="off" className="mt-2 block w-full rounded-xl border p-3 text-slate-900 dark:bg-slate-800 dark:text-white" value={word} onChange={e=>setWord(e.target.value)}/></label>
   </SchoolFormDialog>}
  </>}
 </div>
}
