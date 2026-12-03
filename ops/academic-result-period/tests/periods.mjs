import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resultPeriod, resultPeriodLabel, resultPeriodParts, resultPeriodKey, courseResultsByPeriod, compareResultPeriods } from '../../../KCS Nexus/frontend/src/utils/academicResultPeriod.ts'

const q1 = '2026-2027::Semester 1 · Quarter 1::APPROVED'
const q2 = '2026-2027::Semester 1 · Quarter 2::SUBMITTED'
test('published result exposes its recorded year, semester and quarter, without workflow codes', () => {
  assert.equal(resultPeriodLabel(q1, 'en'), '2026-2027 · Semester 1 · Quarter 1')
  assert.equal(resultPeriodLabel(q1, 'fr'), '2026-2027 · Semestre 1 · Trimestre 1')
  assert.deepEqual(resultPeriodParts({ academicYear: '2026-2027', term: 'Semester 1 · Quarter 2' }, 'fr'), { year: '2026-2027', semester: 'Semestre 1', quarter: 'Trimestre 2' })
})
test('the same course in two quarters or school years never becomes a mixed average', () => {
  const grade = (period, percentage) => ({ period, percentage, letterGrade: 'B', courseId: 'math', course: { name: 'Mathematics' } })
  const rows = courseResultsByPeriod([grade(q1, 80), grade(q1, 90), grade(q2, 50), grade('2025-2026::Semester 1 · Quarter 1::APPROVED', 30)])
  assert.equal(rows.length, 3)
  assert.equal(rows.find(r => resultPeriodKey(r.period) === resultPeriodKey(q1)).average, 85)
  assert.equal(rows.find(r => resultPeriodKey(r.period) === resultPeriodKey(q2)).average, 50)
  assert.equal(rows.find(r => resultPeriod(r.period).year === '2025-2026').average, 30)
})
test('two different course records sharing a name stay separate', () => {
  const rows = courseResultsByPeriod(['math-a', 'math-b'].map((id, i) => ({ courseId: id, course: { name: 'Mathematics' }, period: q1, percentage: 40 + i * 40, letterGrade: 'B' })))
  assert.equal(rows.length, 2)
  assert.notEqual(rows[0].key, rows[1].key)
})
test('semester and annual summaries describe their aggregate scope, without inventing a quarter', () => {
  assert.equal(resultPeriodParts({ academicYear: '2026-2027', term: 'Semester 2' }, 'en').quarter, 'Semester summary')
  assert.deepEqual(resultPeriodParts('2026-2027 · Annual final', 'fr'), { year: '2026-2027', semester: 'Tous les semestres', quarter: 'Bilan annuel' })
})
test('missing metadata stays explicit rather than being inferred from today or publication date', () => {
  assert.equal(resultPeriodLabel(null, 'en'), 'Not specified · Period not specified')
  assert.equal(resultPeriod(null).year, null)
  assert.equal(resultPeriod('Quiz').year, null)
  assert.equal(resultPeriodLabel('Quiz', 'fr'), 'Non précisée · Quiz')
})
test('legacy semester spelling and trimester names retain their actual academic context', () => {
  assert.equal(resultPeriodLabel('2026-2027::SEMESTER1.QUARTER 2::APPROVED', 'en'), '2026-2027 · Semester 1 · Quarter 2')
  assert.equal(resultPeriodLabel('2026-2027 · Quarter 3', 'en'), '2026-2027 · Semester 2 · Quarter 3')
  assert.equal(resultPeriodLabel('2026-2027 · Semester 2 · Trimester 4', 'en'), '2026-2027 · Semester 2 · Quarter 4')
})
test('period filters identify approved and submitted records of the same academic period', () => {
  assert.equal(resultPeriodKey(q1), resultPeriodKey(q1.replace('APPROVED', 'SUBMITTED')))
  assert.notEqual(resultPeriodKey(q1), resultPeriodKey(q2))
})
test('historical periods sort by academic year and reporting order, not upload time', () => {
  const periods = [q1, '2025-2026 · Annual final', '2026-2027 · Semester 1', '2026-2027 · Semester 2 · Quarter 3', q2].sort(compareResultPeriods)
  assert.equal(periods[0], '2026-2027 · Semester 2 · Quarter 3')
  assert.equal(periods[1], '2026-2027 · Semester 1')
  assert.equal(periods.at(-1), '2025-2026 · Annual final')
})
