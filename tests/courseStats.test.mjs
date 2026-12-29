import assert from 'node:assert/strict'
import { build } from 'esbuild'

const result = await build({ entryPoints: ['src/lib/calc.ts'], bundle: true, write: false, format: 'esm' })
const { calculateStudentStats } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
const now = new Date('2026-12-29T12:00:00+07:00')
const courses = [
  { id: 'old', owner_id: 'owner', student_id: 'student', subject: 'คณิตศาสตร์', start_date: '2026-12-09', content: '', purchased_minutes: 480, price_baht: 4000, archived_at: '2026-12-28', created_at: '', updated_at: '' },
  { id: 'new', owner_id: 'owner', student_id: 'student', subject: 'คณิตศาสตร์', start_date: '2026-12-29', content: '', purchased_minutes: 480, price_baht: 4000, archived_at: null, created_at: '', updated_at: '' },
]
const logs = [
  { id: 'l1', owner_id: 'owner', session_id: 's1', course_id: 'old', taught_on: '2026-12-28', actual_minutes: 540, created_at: '', updated_at: '' },
]
const stats = calculateStudentStats(courses.slice(0, 1), logs, [], [], now)
assert.equal(stats.remainingMinutes, 0, 'completed course has no remaining hours')
assert.equal(stats.overMinutes, 60, 'overrun is kept separately')
const combined = calculateStudentStats(courses, logs, [], [], now)
assert.equal(combined.remainingMinutes, 480, 'old overrun must not be deducted from the new course')
assert.equal(combined.overMinutes, 60, 'overrun remains on the old course only')
console.log('PASS: per-course remaining and overrun are independent')
