import assert from 'node:assert/strict'
import { build } from 'esbuild'

const bundle = await build({ entryPoints: ['src/lib/studentList.ts'], bundle: true, write: false, format: 'esm' })
const { studentListRows } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const students = [
  { id: 'a', nickname: 'เอ', archived_at: null },
  { id: 'b', nickname: 'บี', archived_at: null },
  { id: 'c', nickname: 'ซี', archived_at: null },
  { id: 'd', nickname: 'ดี', archived_at: '2026-01-01' },
  { id: 'e', nickname: 'อี', color_hex: '#F5A9C0', archived_at: null, paused_at: '2026-01-01' },
]
const courses = [
  { id: 'am', student_id: 'a', subject: 'คณิตศาสตร์', purchased_minutes: 600 },
  { id: 'as', student_id: 'a', subject: 'วิทยาศาสตร์', purchased_minutes: 300 },
  { id: 'bm', student_id: 'b', subject: 'คณิตศาสตร์', purchased_minutes: 120 },
  { id: 'cm', student_id: 'c', subject: 'คณิตศาสตร์', purchased_minutes: 1800 },
  { id: 'dm', student_id: 'd', subject: 'คณิตศาสตร์', purchased_minutes: 240 },
].map(course => ({ ...course, start_date: '2026-01-01', archived_at: null, price_baht: 1000 }))
const rules = [
  { course_id: 'am', weekday: 1 }, { course_id: 'as', weekday: 2 },
  { course_id: 'bm', weekday: 2 }, { course_id: 'cm', weekday: 1 },
].map((rule, index) => ({ ...rule, id: `rule-${index}`, active: true, effective_from: '2026-01-01', start_time: '10:00', end_time: '12:00' }))
const sessions = [
  { course_id: 'am', session_date: '2099-01-04', start_time: '09:00', end_time: '19:00' },
  { course_id: 'as', session_date: '2099-01-03', start_time: '09:00', end_time: '14:00' },
  { course_id: 'bm', session_date: '2099-01-02', start_time: '09:00', end_time: '11:00' },
].map((session, index) => ({ ...session, id: `session-${index}`, status: 'scheduled' }))
const data = { students, courses, rules, sessions, logs: [], payments: [], attachments: [] }
const options = { archived: false, search: '', weekday: '', subject: '', sort: 'name' }
const rows = patch => studentListRows(data, { ...options, ...patch })
const keys = patch => rows(patch).map(row => row.courseId)
assert.equal(rows({}).filter(row => row.student.id === 'a').length, 2, 'a student with two courses has one row per course')
assert.deepEqual(rows({}).filter(row => row.student.id === 'a').map(row => row.subjects), [['คณิตศาสตร์'], ['วิทยาศาสตร์']])
assert.equal(rows({}).find(row => row.courseId === 'as').stats.remainingMinutes, 300, 'hours are counted per course')
assert.deepEqual(keys({ sort: 'remaining-desc' }), ['cm', 'am', 'as', 'bm'])
assert.deepEqual(keys({ sort: 'remaining-asc' }), ['bm', 'as', 'am', 'cm'])
assert.deepEqual(keys({ sort: 'end-asc' }), ['bm', 'as', 'am', 'cm'])
assert.deepEqual(keys({ sort: 'end-desc' }), ['am', 'as', 'bm', 'cm'], 'unknown dates stay last in either direction')
assert.deepEqual(keys({ weekday: '2' }), ['bm', 'as'])
assert.deepEqual(keys({ subject: 'วิทยาศาสตร์' }), ['as'])
assert.deepEqual(keys({ weekday: '2', subject: 'คณิตศาสตร์' }), ['bm'], 'day and subject must match the same course')
assert.deepEqual(keys({ weekday: '7' }), [])
assert.deepEqual(keys({ search: '  บี ' }), ['bm'])
assert.deepEqual(keys({ archived: true }), ['dm'])
assert.deepEqual(rows({ paused: true }).map(row => row.student.id), ['e'], 'paused students have their own tab')
assert.equal(rows({}).some(row => row.student.id === 'e'), false, 'paused students are not in the active list')
const coursePausedData = structuredClone(data)
coursePausedData.courses.find(course => course.id === 'as').paused_at = '2026-01-01'
const pausedCourseRow = studentListRows(coursePausedData, options).find(row => row.courseId === 'as')
assert.equal(pausedCourseRow.paused, true, 'course-level pause is marked on the row')
assert.equal(pausedCourseRow.endLabel, 'หยุดเรียนชั่วคราว', 'paused course does not show a finish estimate')
assert.equal(courses.length, data.courses.length)
assert.equal(data.students[0].id, 'a', 'sorting must not mutate the original data')
const partial = structuredClone(data)
partial.sessions = partial.sessions.filter(session => session.course_id !== 'as')
const partialRows = studentListRows(partial, options)
assert.equal(partialRows.find(row => row.courseId === 'as').endDate, null, 'a course without future sessions has no end estimate')
assert.ok(partialRows.find(row => row.courseId === 'am').endDate, 'other courses keep their own end estimate')
console.log('PASS: per-course rows, separate hours, finish dates, filters, search and archive')
export { data }
