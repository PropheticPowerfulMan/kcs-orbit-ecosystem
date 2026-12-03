import { academicPerformance as tone } from '@/utils/academicPerformance'
import { resultPeriodLabel } from '@/utils/academicResultPeriod'
import { AcademicResultPeriodLabel } from '@/components/shared/AcademicResultPeriod'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TrendingUp, ArrowUpRight } from 'lucide-react'
import { useUIStore } from '@/store/uiStore'
import './learnerDashboardPanels.css'

type Row = { key: string; course: string; period: string; average: number; letter: string; count: number }
export default function CourseAverageOverview({ rows }: { rows: Row[] }) {
  const language = useUIStore(s => s.language), fr = language === 'fr', tr = (a: string, b: string) => fr ? a : b
  const [query, setQuery] = useState(''), [limit, setLimit] = useState(6)
  const filtered = useMemo(() => rows.filter(r => `${r.course} ${r.period} ${resultPeriodLabel(r.period, language)}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())), [rows, query, language])
  return <section className="learner-course-overview" data-course-average-overview>
    <header><span className="lco-icon"><TrendingUp size={20}/></span><div><p>{tr('Mes résultats publiés · par période', 'My published results · by period')}</p><h2>{tr('Moyennes par cours', 'Course averages')}</h2></div><Link to="/portal/student/grades" aria-label={tr('Voir le bulletin', 'View report')}><ArrowUpRight size={20}/></Link></header>
    {rows.length > 6 && <input type="search" value={query} onChange={e => { setQuery(e.target.value); setLimit(6) }} placeholder={tr('Cours, année ou quarter…', 'Course, year or quarter…')} aria-label={tr('Rechercher les moyennes par cours et période', 'Search course averages and periods')}/>}
    <div className="lco-list">{filtered.slice(0, limit).map(row => {
      const valid = Number.isFinite(row.average) && row.average >= 0 && row.average <= 100, band = valid ? tone(row.average) : null
      return <article key={row.key} data-performance={band?.key || 'pending'} data-course-period={row.period}>
        <div className="lco-row"><h3>{row.course}</h3><strong style={{ color: band?.color }}>{valid ? row.average.toFixed(2) + '%' : '—'}<small>{band?.letter || '—'}</small></strong></div>
        <AcademicResultPeriodLabel context={row.period}/>
        <div className="lco-track" role="progressbar" aria-label={`${row.course} · ${resultPeriodLabel(row.period, language)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={valid ? row.average : undefined}><span style={{ width: (valid ? row.average : 0) + '%', background: band?.color }}/></div>
        <div className="lco-caption"><span>{band ? band.label[fr ? 0 : 1] : tr('En attente de résultat', 'Awaiting result')}</span><span>{row.count} {tr('résultat(s) publié(s)', 'published result(s)')}</span></div>
      </article>
    })}</div>
    {!filtered.length && <p className="lco-empty">{tr('Aucun résultat publié ne correspond.', 'No matching published results.')}</p>}
    {filtered.length > limit && <button onClick={() => setLimit(n => n + 6)}>{tr('Voir les autres cours', 'Show more courses')} ({filtered.length - limit})</button>}
    <details className="lco-legend"><summary>{tr('Comprendre les couleurs', 'Understanding the colours')}</summary><p>{tr('90–100 % : excellent · 80–89 % : très bon · 70–79 % : réussite · 60–69 % : à renforcer · moins de 60 % : accompagnement. Chaque moyenne concerne uniquement la période indiquée.', '90–100%: excellent · 80–89%: strong · 70–79%: passing · 60–69%: follow-up · below 60%: support. Each average covers only its stated period.')}</p></details>
  </section>
}
