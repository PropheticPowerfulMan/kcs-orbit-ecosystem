import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw, Search } from 'lucide-react'
import { classChoices, initialFilters, searchPromotions, type PromotionRow } from './promotionFilters'

type RosterProps = {
  items: PromotionRow[]
  fr: boolean
  decisions: Record<string, string>
  onDecision: (id: string, value: string) => void
}

export default function PromotionRoster({items, fr, decisions, onDecision}: RosterProps) {
  const tr = (f: string, e: string) => fr ? f : e
  const [filters, setFilters] = useState(initialFilters)
  const viewport = useRef<HTMLDivElement>(null)
  const classrooms = useMemo(() => classChoices(items, 'fromClassName'), [items])
  const destinations = useMemo(() => classChoices(items, 'toClassName'), [items])
  const outcomes = useMemo(() => [...new Set(items.map(row => row.action))], [items])
  const visible = useMemo(() => searchPromotions(items, decisions, filters), [items, decisions, filters])
  const changed = items.filter(row => decisions[row.studentId] && decisions[row.studentId] !== 'AUTO').length
  const update = (key: keyof typeof filters, value: string) => setFilters(prev => ({...prev, [key]:value}))
  useEffect(() => {
    if (viewport.current) {
      viewport.current.scrollTop = 0
      viewport.current.scrollLeft = 0
    }
  }, [filters, items])
  const actions: Record<string, string> = {
    AUTO: tr('Automatique','Automatic'),
    PROMOTE: tr('Passage','Promote'),
    REPEAT: tr('Redoublement','Repeat'),
    GRADUATE: tr('Fin des études','Graduate'),
    HOLD: tr('À examiner','Review required'),
    MANUAL_TRANSFER: tr('Affectation manuelle','Manual placement')
  }
  const control = 'w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 focus:ring-2 focus:ring-teal-500 dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-white'
  const label = 'flex min-w-0 flex-col gap-1 text-xs font-bold text-slate-700 dark:text-slate-200'
  const select = (key: Exclude<keyof typeof filters, 'query'>, title: string, all: string, options: [string, string][]) =>
    <label className={label}>{title}
      <select className={control} name={key} value={filters[key]} onChange={event => update(key, event.target.value)}>
        <option value="">{all}</option>
        {options.map(([value, text]) => <option value={value} key={value}>{text}</option>)}
      </select>
    </label>
  const options = (classes: string[], key: 'fromClassName' | 'toClassName') => {
    const result: [string,string][] = classes.map(name => [name, name])
    if (items.some(row => !row[key]?.trim())) result.push(['-', tr('Sans classe','No class')])
    return result
  }
  const actionOptions = (values: string[]): [string,string][] => values.map(v => [v, actions[v] || v])
  const cell = '!px-3 !py-3 align-middle whitespace-normal break-words !text-left'
  const average = '!px-3 !py-3 align-middle tabular-nums !text-center'
  return <div className="mt-4 min-w-0" data-promotion-roster="">
    <div role="search" aria-label={tr('Recherche dans les décisions de passage','Search promotion decisions')}
      className="grid min-w-0 grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-kcs-blue-700 dark:bg-kcs-blue-900 sm:grid-cols-2 xl:grid-cols-4">
      <label className={label+' sm:col-span-2'}>
        <span className="flex items-center gap-1.5"><Search size={15}/>{tr('Nom de l’élève ou classe actuelle','Learner name or current class')}</span>
        <input className={control} name="query" type="search" autoComplete="off" value={filters.query}
          onKeyDown={e => {if(e.key === 'Enter') e.preventDefault()}}
          placeholder={tr('Ex. Mukendi Grade 1 ou G12','e.g. Mukendi Grade 1 or G12')}
          onChange={event => update('query',event.target.value)} />
      </label>
      {select('classroom',tr('Classe actuelle','Current class'),tr('Toutes les classes','All classes'),options(classrooms,'fromClassName'))}
      {select('target',tr('Classe proposée','Proposed class'),tr('Toutes les destinations','All destinations'),options(destinations,'toClassName'))}
      {select('score',tr('Moyenne annuelle','Annual average'),tr('Toutes les moyennes','All averages'),[
        ['passed',tr('70 % et plus','70% and above')],['below',tr('Moins de 70 %','Below 70%')],['missing',tr('Sans moyenne','Missing average')]
      ])}
      {select('result',tr('Décision calculée','Calculated'),tr('Toutes les décisions','All outcomes'),actionOptions(outcomes))}
      {select('decision',tr('Décision manuelle','Manual decision'),tr('Tous les choix','All choices'),[
        ['changed',tr('Choix manuels uniquement','Manual choices only')],...actionOptions(['AUTO','PROMOTE','REPEAT','GRADUATE'])
      ])}
      {select('order',tr('Trier par','Sort by'),tr('Ordre initial','Original order'),[
        ['name',tr('Nom A–Z','Name A–Z')],['high',tr('Moyenne décroissante','Highest average first')],['low',tr('Moyenne croissante','Lowest average first')]
      ])}
    </div>
    <div className="my-3 flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="text-sm font-bold text-slate-800 dark:text-slate-100" data-promotion-count="">
        {tr('Élèves affichés','Learners shown')} · {visible.length} / {items.length}
        <span className="ml-3 font-normal">{tr('Choix manuels au total','Total manual choices')} · {changed}</span>
      </p>
      <button type="button" className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 dark:border-kcs-blue-600 dark:bg-kcs-blue-900 dark:text-white"
        onClick={() => setFilters(initialFilters)}><RotateCcw size={15}/>{tr('Effacer les filtres','Reset filters')}</button>
    </div>
    {!visible.length ? <p className="rounded-xl bg-white p-4 text-sm text-slate-800 dark:bg-kcs-blue-950 dark:text-white">
      {items.length ? tr('Aucun élève ne correspond. Modifiez ou effacez les filtres.','No matching learners. Change or reset the filters.') : tr('Aucun élève dans cette prévisualisation.','There are no learners in this preview.')}
    </p> : <div ref={viewport} className="max-h-[420px] overflow-auto rounded-xl bg-white dark:bg-kcs-blue-950">
      <table data-promotion-preview="" aria-label={tr('Prévisualisation du passage','Promotion preview')} className="w-full min-w-[860px] table-fixed text-sm">
        <colgroup>{[26,16,12,24,22].map(width => <col key={width} style={{width:width+'%'}}/>)}</colgroup>
        <thead className="sticky top-0 bg-kcs-blue-900 text-white"><tr>
          <th scope="col" className={cell}>{tr('Élève','Learner')}</th>
          <th scope="col" className={cell}>{tr('Classe actuelle','Current class')}</th>
          <th scope="col" className={average}>{tr('Moyenne','Average')}</th>
          <th scope="col" className={cell}>{tr('Décision calculée','Calculated')}</th>
          <th scope="col" className={cell}>{tr('Décision manuelle','Manual decision')}</th>
        </tr></thead>
        <tbody>{visible.map(item => <tr key={item.studentId} className="border-b dark:border-kcs-blue-800">
          <td className={cell+' font-bold'}>{item.studentName}</td>
          <td className={cell}>{item.fromClassName || '—'}</td>
          <td className={average}>{item.averagePercent == null ? '—' : item.averagePercent+'%'}</td>
          <td className={cell}>{actions[item.action] || item.action} → {item.toClassName || '—'}</td>
          <td className={cell}><select className={control} aria-label={tr('Décision manuelle','Manual decision')+' · '+item.studentName}
            value={decisions[item.studentId] || 'AUTO'} onChange={event => onDecision(item.studentId,event.target.value)}>
            {actionOptions(['AUTO','PROMOTE','REPEAT','GRADUATE']).map(([value,text]) => <option value={value} key={value}>{text}</option>)}
          </select></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {visible.length !== items.length && <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
      {tr('Les filtres limitent uniquement l’affichage. Les décisions des autres élèves sont conservées. La synchronisation porte sur toute la liste.',
          'Filters only change the display. Other learners’ decisions are preserved. Synchronization applies to the entire list.')}
    </p>}
  </div>
}
