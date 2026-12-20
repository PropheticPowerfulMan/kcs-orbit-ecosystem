import { useMemo, useState } from 'react'
import { ArrowDownUp, RotateCcw, Search, SlidersHorizontal } from 'lucide-react'
import { emptyFilters, type Filters, type Item } from './submissionHistory'

type Props = {
  items: Item[]
  filters: Filters
  onChange: (filters: Filters) => void
  teacher: boolean
  fr: boolean
  matches: number
  total: number
}
const field = 'w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-[#102b40] dark:text-white'
const label = 'grid min-w-0 gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200'
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold dark:border-slate-600 dark:text-white'
const distinct = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b, 'fr', {numeric:true}))

export default function SubmissionFilters({items, filters, onChange, teacher, fr, matches, total}: Props) {
  const tr = (a:string,b:string) => fr ? a : b
  const [open, setOpen] = useState(false)
  const active = (Object.keys(filters) as (keyof Filters)[]).filter(k => k !== 'query' && k !== 'sort' && filters[k]).length
  const update = (key: keyof Filters, value: string) => onChange({...filters, [key]:value})
  const {years, grades, courses} = useMemo(() => ({
    years: distinct(items.flatMap(i => [i.academicYear,...(i.history ?? []).map(v => v.academicYear)])).reverse(),
    grades: distinct(items.map(i => i.course.grade)),
    courses: [...new Map(items.map(i => [i.id,i.course])).entries()].sort((a,b) => a[1].name.localeCompare(b[1].name)),
  }),[items])
  function select(key: keyof Filters, title: string, any: string, options: string[][]) {
    return <label className={label}>{title}
      <select className={field} value={filters[key]} onChange={e => update(key,e.target.value)}>
        <option value="">{any}</option>
        {options.map(([value,title]) => <option key={value} value={value}>{title}</option>)}
      </select>
    </label>
  }
  const queryLabel = tr('Rechercher dans l’historique','Search submission history')
  return <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-600 dark:bg-[#153347] sm:p-4">
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative min-w-0 basis-full sm:flex-1">
        <Search size={17} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-200"/>
        <input type="search" aria-label={queryLabel} className={field + ' pl-10'} value={filters.query} onChange={e=>update('query',e.target.value)}
          placeholder={tr('Titre, fichier, cours, note, enseignant…','Title, file, course, note, teacher…')}/>
      </label>
      <button type="button" className={button + (open || active ? ' bg-teal-100 text-teal-950 dark:bg-teal-900' : '')}
        aria-expanded={open} aria-controls="submission-criteria" onClick={()=>setOpen(!open)}>
        <SlidersHorizontal size={16}/>{tr('Filtres','Filters')}{active > 0 && ' (' + active + ')'}
      </button>
      <button type="button" className={button} onClick={()=>onChange({...emptyFilters})}>
        <RotateCcw size={15}/>{tr('Réinitialiser','Reset')}
      </button>
    </div>
    <div id="submission-criteria" hidden={!open}>
      <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {select('courseId',tr('Cours','Course'),tr('Tous les cours','All courses'),courses.map(([id,c])=>[id,[c.name,c.grade,c.code].filter(Boolean).join(' · ')]))}
        {select('grade',tr('Classe','Grade'),tr('Toutes les classes','All grades'),grades.map(g=>[g,g]))}
        {select('academicYear',tr('Année scolaire','Academic year'),tr('Toutes les années','All years'),years.map(y=>[y,y]))}
        {select('format','Format',tr('Tous les formats','All formats'),['pdf','doc','docx'].map(f=>[f,f.toUpperCase()]))}
        {select('version','Version',tr('Toutes les versions','All versions'),[['current',tr('Actuelle','Current')],['archived',tr('Archivée','Archived')]])}
        {teacher && select('audience',tr('Public','Audience'),tr('Tous les publics','All audiences'),[['SELECTED',tr('Envoi ciblé','Selected recipients')],['COURSE',tr('Cours entier','Whole course')]])}
        {teacher && <label className={label}>{tr('Destinataire nommé','Named recipient')}
          <input type="search" className={field} placeholder={tr('Nom, matricule ou e-mail','Name, ID or email')} value={filters.recipient} onChange={e=>update('recipient',e.target.value)}/>
        </label>}
        {(['start','end'] as const).map(key=><label key={key} className={label}>
          {key==='start'?tr('Du (Kinshasa)','From (Kinshasa)'):tr('Au inclus (Kinshasa)','Through (Kinshasa)')}
          <input type="date" className={field} value={filters[key]} onChange={e=>update(key,e.target.value)}/>
        </label>)}
      </div>
      {filters.end && filters.start > filters.end && <p role="alert" className="mt-2 text-sm font-semibold text-rose-700 dark:text-rose-200">
        {tr('La date de fin précède la date de début.','The end date is earlier than the start date.')}
      </p>}
      {teacher && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{tr('Le filtre par nom couvre les personnes sélectionnées individuellement ou par classe, ainsi que les contacts ajoutés. Utilisez « Cours entier » pour les envois collectifs.', 'Named recipients include individual and class selections and added contacts. Use “Whole course” for course-wide publications.')}</p>}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
      <span role="status">{matches} / {total} {tr('envois','submissions')}</span>
      <label className="flex items-center gap-1"><ArrowDownUp size={15}/>
        <select className="rounded-md bg-transparent px-1 py-1 text-sm dark:bg-[#153347]" aria-label={tr('Trier par date','Sort by date')} value={filters.sort} onChange={e=>update('sort',e.target.value)}>
          <option value="newest">{tr('Plus récents','Newest first')}</option>
          <option value="oldest">{tr('Plus anciens','Oldest first')}</option>
        </select>
      </label>
    </div>
  </div>
}
