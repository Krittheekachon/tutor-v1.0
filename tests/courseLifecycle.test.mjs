import assert from 'node:assert/strict'
import { build } from 'esbuild'

const result = await build({ entryPoints: ['src/lib/courseLifecycle.ts'], bundle: true, write: false, format: 'esm' })
const { estimateNewCoursePlan, findFinishedCleanupTargets } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
const slots = [
  { weekday: 1, start_time: '17:00', end_time: '18:30' },
  { weekday: 3, start_time: '17:00', end_time: '18:30' },
]
const plan = estimateNewCoursePlan({
  startDate: '2026-12-29',
  slots,
  purchasedMinutes: 480,
  now: new Date('2026-12-29T12:00:00+07:00'),
})
assert.deepEqual(plan, {
  firstSessionDate: '2026-12-30',
  firstSessionStart: '17:00',
  firstSessionEnd: '18:30',
  estimatedEndDate: '2027-01-18',
  sessionCount: 6,
  shortfallMinutes: 0,
})
const pastSlotPlan = estimateNewCoursePlan({
  startDate: '2026-12-28',
  slots: [{ weekday: 1, start_time: '17:00', end_time: '18:30' }],
  purchasedMinutes: 90,
  now: new Date('2026-12-28T19:00:00+07:00'),
})
assert.equal(pastSlotPlan.firstSessionDate, '2027-01-04', 'past lesson time today is not counted as upcoming')

const cleanup = findFinishedCleanupTargets({
  students: [
    { id: 's1', archived_at: null },
    { id: 's2', archived_at: null },
    { id: 's3', archived_at: null },
    { id: 's4', archived_at: '2026-11-01' },
  ],
  courses: [
    { id: 'c1', student_id: 's1', purchased_minutes: 60, archived_at: null },
    { id: 'c2', student_id: 's2', purchased_minutes: 60, archived_at: null },
    { id: 'c5', student_id: 's2', purchased_minutes: 60, archived_at: null },
    { id: 'c3', student_id: 's3', purchased_minutes: 60, archived_at: '2026-11-01' },
    { id: 'c4', student_id: 's4', purchased_minutes: 60, archived_at: null },
  ],
  logs: [
    { course_id: 'c1', actual_minutes: 60 },
    { course_id: 'c2', actual_minutes: 30 },
    { course_id: 'c5', actual_minutes: 60 },
    { course_id: 'c4', actual_minutes: 60 },
  ],
})
assert.deepEqual(cleanup.courseIds.sort(), ['c1', 'c4', 'c5'], 'completed courses are archived')
assert.deepEqual(cleanup.studentIds.sort(), ['s1', 's3'], 'only students with no remaining study are archived')
console.log('PASS: new course plan dates and one-time finished cleanup targets')
