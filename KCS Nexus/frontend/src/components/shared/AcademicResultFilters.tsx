import { useId } from 'react'
import { CalendarRange, RotateCcw, Loader2 as LoaderCircle } from 'lucide-react'
import { useUIStore } from '@/store/uiStore'
import type { ResultSelection } from '@/hooks/useAcademicResults'
import './academicResultFilters.css'

type Props = { selected: ResultSelection; years: string[]; custom: boolean; loading: boolean; error: string; change: (field: keyof ResultSelection, value: string) => void; reset: () => void; retry: () => void }
export default function AcademicResultFilters(p: Props) {
  const id = useId(), fr = useUIStore(s => s.language) === 'fr'
  const quarters = p.selected.semester === '1' ? ['1', '2'] : p.selected.semester === '2' ? ['3', '4'] : ['1', '2', '3', '4']
  return <section className="academic-result-filters" data-academic-result-filters aria-busy={p.loading}>
    <header><span><CalendarRange size={19}/><strong>{fr ? 'Explorer mes résultats' : 'Explore academic results'}</strong></span><button type="button" onClick={p.reset} disabled={!p.custom}><RotateCcw size={14}/>{fr ? 'Période récente' : 'Latest period'}</button></header>
    <div className="arf-fields">
      <label htmlFor={id+'-year'}>{fr ? 'Année scolaire' : 'School year'}<select id={id+'-year'} value={p.selected.year} onChange={e => p.change('year', e.target.value)}>{!p.selected.year && <option value="">{fr ? 'Choisir une année' : 'Choose a year'}</option>}{p.years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
      <label htmlFor={id+'-semester'}>{fr ? 'Semestre' : 'Semester'}<select id={id+'-semester'} value={p.selected.semester} disabled={!p.selected.year} onChange={e => p.change('semester', e.target.value)}><option value="all">{fr ? 'Toute l’année scolaire' : 'Whole school year'}</option>{['1','2'].map(n => <option key={n} value={n}>{fr ? 'Semestre' : 'Semester'} {n}</option>)}</select></label>
      <label htmlFor={id+'-quarter'}>{fr ? 'Trimestre (quarter)' : 'Quarter'}<select id={id+'-quarter'} value={p.selected.quarter} disabled={!p.selected.year} onChange={e => p.change('quarter', e.target.value)}><option value="all">{fr ? 'Synthèse de la sélection' : 'Selection summary'}</option>{quarters.map(n => <option key={n} value={n}>{fr ? 'Trimestre' : 'Quarter'} {n}</option>)}</select></label>
    </div>
    <p>{fr ? 'La sélection filtre les notes, leur moyenne et les bulletins publiés. Le transcript conserve l’ensemble du parcours scolaire.' : 'This selection filters grades, their average and released report cards. The transcript keeps the full academic record.'}</p>
    {p.loading && <p className="arf-status" role="status"><LoaderCircle size={16} className="animate-spin"/>{fr ? 'Chargement de la période sélectionnée…' : 'Loading the selected period…'}</p>}
    {p.error && <div className="arf-error" role="alert"><span>{fr ? 'Impossible de charger cette période. Les anciens résultats ne sont pas affichés à sa place.' : 'This period could not be loaded. Previous results are not displayed in its place.'}</span><button type="button" onClick={p.retry}>{fr ? 'Réessayer' : 'Retry'}</button></div>}
  </section>
}
