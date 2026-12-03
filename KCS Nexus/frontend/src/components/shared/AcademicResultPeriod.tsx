import { CalendarDays } from 'lucide-react'
import { useUIStore } from '@/store/uiStore'
import { resultPeriodLabel, resultPeriodParts, type ResultPeriodInput } from '@/utils/academicResultPeriod'
import './academicResultPeriod.css'

type Props = { context?: ResultPeriodInput | string | null; title?: string }
export function AcademicResultPeriodLabel({ context }: Props) {
  const language = useUIStore(s => s.language)
  return <span className="academic-result-period-label" data-academic-result-period-label><CalendarDays size={13} aria-hidden="true"/><span>{resultPeriodLabel(context, language)}</span></span>
}
export default function AcademicResultPeriod({ context, title }: Props) {
  const language = useUIStore(s => s.language), fr = language === 'fr', parts = resultPeriodParts(context, language)
  return <section className="academic-result-period" data-academic-result-period aria-label={title || (fr ? 'Période de la moyenne affichée' : 'Period of the displayed average')}>
    <div className="arp-heading"><CalendarDays size={19} aria-hidden="true"/><strong>{title || (fr ? 'Période de la moyenne affichée' : 'Period of the displayed average')}</strong></div>
    <dl>{[[fr ? 'Année scolaire' : 'School year', parts.year], [fr ? 'Semestre' : 'Semester', parts.semester], [fr ? 'Trimestre (quarter)' : 'Quarter', parts.quarter]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>
}
