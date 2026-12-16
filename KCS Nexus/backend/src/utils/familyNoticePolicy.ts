// Temporary school policy. Only explicit opt-in re-enables family notices.
export function notifyShiningFamilies() {
  return process.env.KCS_SHINING_PARENT_NOTICES === 'true'
}

const accessFields = new Set([
  'password', 'passwordHash', 'passwordChangedAt', 'temporaryPassword', 'newPassword',
  'mustChangePassword', 'failedLoginAttempts', 'lastFailedLoginAt', 'loginLockedUntil',
  'accessCode', 'username',
])

function comparable(key: string, value: unknown) {
  if (key === 'dateOfBirth' && value instanceof Date) return value.toISOString().slice(0, 10)
  if (key === 'dateOfBirth' && typeof value === 'string') return value.slice(0, 10)
  if (value == null) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  const text = String(value).trim()
  return key === 'status' ? text.toLowerCase() : text
}

/** Compare the submitted business fields, not the account's updatedAt timestamp. */
export function notifyFamilyOfRecordChange(previous: unknown, patch: object) {
  const before = (previous ?? {}) as Record<string, unknown>
  const changed = Object.entries(patch).filter(([key, value]) =>
    value !== undefined && comparable(key, before[key]) !== comparable(key, value))
  return changed.some(([key]) => !accessFields.has(key) && (key !== 'email' || !changed.some(([field]) => accessFields.has(field))))
    || (changed.length > 0 && process.env.KCS_PARENT_ACCESS_RECORD_NOTICES === 'true')
}

export function allowShiningMail(audience: 'PARENT' | 'LEARNER', sharedWithFamily: boolean) {
  return notifyShiningFamilies() || (audience === 'LEARNER' && !sharedWithFamily)
}

// Limit this temporary pause to e-mail about school-record edits. SMS and portal alerts stay independent.
export function studentRecordMail(action:string,learner:string|null|undefined,family:unknown[]){
  const identity=(learner??'').trim().toLowerCase()
  const contacts=family.filter((v):v is string=>typeof v==='string').map(v=>v.trim().toLowerCase()).filter(Boolean)
  if(action!=='updated')return [...new Set([identity,...contacts].filter(Boolean))]
  return identity&&!contacts.includes(identity)?[identity]:[]
}
export function pausedRecordEmail(value:unknown){
  const m=(value??{})as Record<string,unknown>
  if(m.action!=='updated'||m.recordAudience==='learner')return false
  return m.kind==='STUDENT_CHANGE'||(m.kind==='ENTITY_CHANGE'&&m.entityType==='student')
}
