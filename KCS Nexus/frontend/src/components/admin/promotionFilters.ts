export type PromotionRow = {
  studentId: string
  studentName: string
  fromClassName?: string | null
  toClassName?: string | null
  action: string
  averagePercent?: number | null
  warnings?: string[]
}

export const initialFilters = {
  query: '', classroom: '', target: '', result: '', decision: '', score: '', order: ''
}

export type PromotionFilters = typeof initialFilters

const words = (value: string): string[] => value.normalize('NFKD')
  .replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe')
  .replace(/\b(?:grade|g)\s*(\d+)\b/g, 'grade $1')
  .match(/[\p{L}]+|\d+/gu) ?? []

const natural = new Intl.Collator('fr', {numeric: true, sensitivity: 'base'})
const classKey = (name: string) => name.replace(/^k\s*(\d)/i, '0-$1').replace(/^grade\s*(\d)/i, '1-$1')

export function classChoices(items: PromotionRow[], key: 'fromClassName' | 'toClassName') {
  const available = new Set(items.map(row => row[key]?.trim()).filter((value): value is string => !!value))
  return [...available].sort((a, b) => natural.compare(classKey(a), classKey(b)))
}

export function searchPromotions(
  items: PromotionRow[], decisions: Record<string, string>, filters: PromotionFilters
) {
  const terms = words(filters.query)
  const classTerms = words(filters.query.match(/\b(?:(?:grade|g)\s*\d+|k\s*[345])\b/i)?.[0] ?? '')
  const matches = items.filter(row => {
    const score = row.averagePercent
    if (filters.classroom && (row.fromClassName?.trim() || '-') !== filters.classroom) return false
    if (filters.target && (row.toClassName?.trim() || '-') !== filters.target) return false
    if (filters.result && row.action !== filters.result) return false
    const decision = decisions[row.studentId] || 'AUTO'
    if (filters.decision === 'changed' ? decision === 'AUTO' : filters.decision && filters.decision !== decision) return false
    if (filters.score === 'missing' && score != null) return false
    if (filters.score === 'below' && (score == null || score >= 70)) return false
    if (filters.score === 'passed' && (score == null || score < 70)) return false
    if (!terms.length) return true
    const current = words(row.fromClassName || '')
    if (classTerms.length && !classTerms.every(term => current.includes(term))) return false
    const tokens = words(row.studentName).concat(current)
    return terms.every(term => tokens.some(token =>
      /^\d+$/.test(term) ? token === term : token.includes(term)
    ))
  })
  const nameOrder = (a: PromotionRow, b: PromotionRow) => natural.compare(a.studentName, b.studentName)
  if (filters.order === 'name') matches.sort(nameOrder)
  if (filters.order === 'high' || filters.order === 'low') {
    matches.sort((a, b) => {
      if (a.averagePercent == null || b.averagePercent == null) {
        return Number(a.averagePercent == null) - Number(b.averagePercent == null) || nameOrder(a, b)
      }
      const delta = a.averagePercent - b.averagePercent
      return (filters.order === 'low' ? delta : -delta) || nameOrder(a, b)
    })
  }
  return matches
}
