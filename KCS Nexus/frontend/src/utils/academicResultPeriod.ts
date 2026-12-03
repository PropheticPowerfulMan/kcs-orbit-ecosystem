/** Display recorded academic context; never infer a school year from publication dates. */
export type ResultPeriodInput = { academicYear?: string | null; term?: string | null; period?: string | null }
export function resultPeriod(input: ResultPeriodInput | string | null | undefined) {
  const value = typeof input === 'string' ? { period: input } : input ?? {}
  const raw = [value.term, value.period].filter(Boolean).join(' ').trim()
  const year = value.academicYear?.trim() || raw.match(/\b\d{4}\s*[-–/]\s*\d{4}\b/)?.[0].replace(/\s*[-–/]\s*/, '-') || null
  const annual = /annual(?:\s+final)?|bilan\s+annuel/i.test(raw)
  const semester = raw.match(/(?:semester|semestre)\s*([12])\b/i)?.[1] || null
  const quarter = raw.match(/(?:quarter|trimester|trimestre)\s*([1-4])\b/i)?.[1] || null
  const known = annual || Boolean(semester || quarter)
  return { year, semester: annual ? null : semester || (quarter ? Number(quarter) <= 2 ? '1' : '2' : null), quarter: annual ? null : quarter, annual, known,
    // Preserve a legacy period title, while removing internal workflow suffixes.
    legacy: known ? '' : raw.replace(/::(?:SUBMITTED|APPROVED)\b/gi, '').replace(/\b\d{4}\s*[-–/]\s*\d{4}\b/g, '').replace(/::|^[\s·.:-]+|[\s·.:-]+$/g, ' ').trim() }
}
export function resultPeriodParts(input: ResultPeriodInput | string | null | undefined, language: string) {
  const p = resultPeriod(input), fr = language === 'fr', unknown = fr ? 'Non précisé' : 'Not specified'
  return { year: p.year || (fr ? 'Non précisée' : 'Not specified'),
    semester: p.annual ? (fr ? 'Tous les semestres' : 'All semesters') : p.semester ? `${fr ? 'Semestre' : 'Semester'} ${p.semester}` : unknown,
    quarter: p.annual ? (fr ? 'Bilan annuel' : 'Annual final') : p.quarter ? `${fr ? 'Trimestre' : 'Quarter'} ${p.quarter}` : p.semester ? (fr ? 'Synthèse du semestre' : 'Semester summary') : p.legacy || unknown }
}
export function resultPeriodLabel(input: ResultPeriodInput | string | null | undefined, language: string) {
  const p = resultPeriod(input), parts = resultPeriodParts(input, language)
  return [parts.year, p.annual ? parts.quarter : [p.semester && parts.semester, p.quarter ? parts.quarter : p.legacy].filter(Boolean).join(' · ') || (language === 'fr' ? 'Période non précisée' : 'Period not specified')].join(' · ')
}
export function resultPeriodKey(input: ResultPeriodInput | string | null | undefined) {
  const p = resultPeriod(input)
  return [p.year || '', p.annual ? 'annual' : p.semester || '', p.quarter || '', p.known ? '' : p.legacy].join('|')
}
export function compareResultPeriods(a: string, b: string) {
  const left = resultPeriod(a), right = resultPeriod(b)
  const rank = (p: ReturnType<typeof resultPeriod>) => p.annual ? 9 : p.quarter ? Number(p.quarter) * 2 : p.semester ? Number(p.semester) * 4 + 1 : 0
  return (right.year || '').localeCompare(left.year || '') || rank(right) - rank(left) || a.localeCompare(b)
}
type CourseGrade = { period: string; percentage: number; letterGrade: string; courseId?: string; course?: { id?: string; name?: string; code?: string } }
export function courseResultsByPeriod(grades: CourseGrade[]) {
  const groups = new Map<string, { key: string; course: string; period: string; average: number; letter: string; count: number }>()
  for (const grade of grades) {
    const course = grade.course?.name || grade.course?.code || 'Course'
    const key = JSON.stringify([grade.courseId || grade.course?.id || grade.course?.code || course, resultPeriodKey(grade.period)])
    const group = groups.get(key) || { key, course, period: grade.period, average: 0, letter: grade.letterGrade || '—', count: 0 }
    group.average += grade.percentage; group.count += 1; groups.set(key, group)
  }
  return [...groups.values()].map(g => ({ ...g, average: g.average / g.count })).sort((a, b) => compareResultPeriods(a.period, b.period) || a.course.localeCompare(b.course))
}
