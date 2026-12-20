export type DocumentFile = { fileName: string; fileSize: number; mimeType?: string }
type Version = DocumentFile & {
  academicYear: string
  title: string
  description?: string
  publishedAt: string
  attachments?: DocumentFile[]
  audienceMode?: 'COURSE' | 'SELECTED'
  targetUserIds?: string[]
  sharedUserIds?: string[]
}
export type Item = Version & {
  id: string
  documentVersion?: string
  history?: Version[]
  course: {
    name: string
    code: string
    grade: string
    teacher?: { user?: { firstName: string; middleName?: string; lastName: string } }
  }
}
export type DisplayItem = Item & { isCurrent: boolean; attachment?: number }
export const emptyFilters = {
  query: '', academicYear: '', courseId: '', grade: '', format: '',
  audience: '', recipient: '', version: '', start: '', end: '', sort: 'newest',
}
export type Filters = typeof emptyFilters

export function documents(item: Version): DocumentFile[] {
  return [item, ...(item.attachments ?? [])]
}

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const terms = (value: string) => normalize(value).trim().split(/\s+/).filter(Boolean)
const localDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Africa/Kinshasa', year: 'numeric', month: '2-digit', day: '2-digit',
})
export function indexHistory(items: Item[], contacts: Map<string, string>) {
  return items.flatMap(item => {
    // Never inherit current recipients, attachments or notes on an older version.
    const versions: DisplayItem[] = [{ ...item, isCurrent: !item.documentVersion }]
    for (const old of item.history ?? []) {
      versions.push({ ...old, id: item.id, course: item.course, isCurrent: false })
    }
    return versions.map(row => {
      const { course } = row
      const user = course.teacher?.user
      const files = documents(row)
      const ids = [...new Set([...(row.targetUserIds ?? []), ...(row.sharedUserIds ?? [])])]
      const people = ids.map(id => normalize(contacts.get(id) ?? '')).filter(Boolean)
      const audience = row.targetUserIds?.length ? 'SELECTED' : row.audienceMode ?? (ids.length ? 'SELECTED' : '')
      const time = Date.parse(row.publishedAt)
      const date = Number.isFinite(time) ? localDate.format(time) : ''
      const text = normalize([row.title, row.description, row.academicYear, course.name, course.code,
        course.grade, user?.firstName, user?.middleName, user?.lastName, date].filter(Boolean).join(' '))
      return { row, text, people, audience, date, time, files: files.map(f => normalize(f.fileName)) }
    })
  })
}

export function searchHistory(index: ReturnType<typeof indexHistory>, filters: Filters) {
  const words = terms(filters.query)
  const recipient = terms(filters.recipient)
  const direction = filters.sort === 'oldest' ? 1 : -1
  return index.filter(({row, text, people, audience, date, files}) => {
    if (filters.courseId && row.id !== filters.courseId) return false
    if (filters.academicYear && row.academicYear !== filters.academicYear) return false
    if (filters.grade && row.course.grade !== filters.grade) return false
    if (filters.version && row.isCurrent !== (filters.version === 'current')) return false
    if (filters.audience && filters.audience !== audience) return false
    if (filters.start && (!date || date < filters.start)) return false
    if (filters.end && (!date || date > filters.end)) return false
    if (recipient.length && !people.some(p => recipient.every(word => p.includes(word)))) return false
    const candidates = filters.format ? files.filter(f => f.endsWith('.' + filters.format)) : files
    return candidates.length && words.every(word => text.includes(word) || candidates.some(f => f.includes(word)) || people.some(p => p.includes(word)))
  }).sort((a,b) => direction * (a.time - b.time)).map(entry => entry.row)
}
