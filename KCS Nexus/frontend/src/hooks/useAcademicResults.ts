import { useEffect, useMemo, useState } from 'react'
import { api } from '@/services/api'
import { resultPeriod, type ResultPeriodInput } from '@/utils/academicResultPeriod'

export type ResultSelection = { year: string; semester: string; quarter: string }
type Summary = ResultPeriodInput & { average?: number | null; gpa?: number | null; source?: string }
export const selectionTerm = (s: ResultSelection) => s.quarter !== 'all' ? `Semester ${Number(s.quarter) <= 2 ? 1 : 2} · Quarter ${s.quarter}` : s.semester !== 'all' ? `Semester ${s.semester}` : 'Annual final'
const fromSummary = (summary?: Summary | null): ResultSelection => {
  const p = resultPeriod(summary)
  return { year: p.year || '', semester: p.semester || 'all', quarter: p.quarter || 'all' }
}
export function matchesResultSelection(value: ResultPeriodInput | string, s: ResultSelection) {
  const p = resultPeriod(value)
  return Boolean(s.year) && p.year === s.year && (s.semester === 'all' || p.semester === s.semester) && (s.quarter === 'all' || p.quarter === s.quarter)
}

/** Keep each response attached to its learner and period; never relabel stale results. */
export default function useAcademicResults<G extends { period: string }, C extends { term: string }>({ studentId, grades, cards, summary, enabled = true }: { studentId?: string | null; grades: G[]; cards: C[]; summary?: Summary | null; enabled?: boolean }) {
  const id = studentId || ''
  const [choice, setChoice] = useState<{ id: string; selection: ResultSelection } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState<{ key: string; grades: G[]; reportCards: C[]; academicSummary: Summary } | null>(null)
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null)
  const custom = choice?.id === id && Boolean(id)
  const selected = custom ? choice!.selection : fromSummary(summary)
  const term = selectionTerm(selected)
  const key = JSON.stringify([id, selected.year, term, custom, enabled])
  const years = useMemo(() => [...new Set([resultPeriod(summary).year, ...grades.map(g => resultPeriod(g.period).year), ...cards.map(c => resultPeriod(c).year)].filter((y): y is string => Boolean(y)))].sort().reverse(), [grades, cards, summary])
  useEffect(() => {
    if (!custom || !id || !selected.year || !enabled) return
    const controller = new AbortController()
    setFailure(null)
    void api.get(`/students/${encodeURIComponent(id)}/results`, { params: { academicYear: selected.year, term }, signal: controller.signal, headers: { 'x-silent-feedback': 'true' } }).then(r => {
      if (!controller.signal.aborted) setResponse({ ...r.data.data, key })
    }).catch(error => {
      if (!controller.signal.aborted) setFailure({ key, message: error?.response?.data?.message || 'RESULTS_LOAD_FAILED' })
    })
    return () => controller.abort()
  }, [key, attempt])
  const current = response?.key === key ? response : null
  const error = failure?.key === key ? failure.message : ''
  const loading = custom && enabled && Boolean(id && selected.year) && !current && !error
  const change = (field: keyof ResultSelection, value: string) => {
    const next = { ...selected, [field]: value }
    if (field === 'year') { next.semester = 'all'; next.quarter = 'all' }
    if (field === 'semester') next.quarter = 'all'
    if (field === 'quarter' && value !== 'all') next.semester = Number(value) <= 2 ? '1' : '2'
    setResponse(null); setFailure(null); setChoice({ id, selection: next })
  }
  return { key, selected, years, custom, loading, error, change,
    reset: () => { setChoice(null); setResponse(null); setFailure(null) },
    retry: () => { setFailure(null); setAttempt(v => v + 1) },
    grades: !enabled ? [] : custom ? current?.grades || [] : grades.filter(g => !selected.year || matchesResultSelection(g.period, selected)),
    reportCards: !enabled ? [] : custom ? current?.reportCards || [] : cards.filter(c => !selected.year || matchesResultSelection(c, selected)),
    summary: !enabled ? { academicYear: selected.year || null, term, average: null, gpa: null } : custom ? current?.academicSummary || { academicYear: selected.year, term, average: null, gpa: null } : summary,
  }
}
