import assert from 'node:assert/strict'
import { build } from 'esbuild'

const tables = {
  students: [
    { id: 's1', owner_id: 'owner', archived_at: null },
    { id: 's2', owner_id: 'owner', archived_at: null },
  ],
  courses: [
    { id: 'c1', owner_id: 'owner', student_id: 's1', archived_at: null },
    { id: 'c2', owner_id: 'owner', student_id: 's2', archived_at: null },
    { id: 'c3', owner_id: 'owner', student_id: 's2', archived_at: null },
  ],
  schedule_rules: [], sessions: [], lesson_logs: [], payments: [], attachments: [],
}
const removedPaths = []
globalThis.__archiveTestClient = {
  from(table) {
    let operation = 'select', values, filters = [], limit = null, singleRow = false
    const matches = row => filters.every(filter => filter(row))
    const query = {
      select() { return query },
      eq(key, value) { filters.push(row => row[key] === value); return query },
      in(key, values) { filters.push(row => values.includes(row[key])); return query },
      is(key, value) { filters.push(row => value === null ? row[key] == null : row[key] === value); return query },
      limit(count) { limit = count; return query },
      single() { singleRow = true; return query },
      update(next) { operation = 'update'; values = next; return query },
      delete() { operation = 'delete'; return query },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          if (operation === 'update') {
            tables[table].filter(matches).forEach(row => Object.assign(row, values))
          }
          if (operation === 'delete') {
            tables[table] = tables[table].filter(row => !matches(row))
          }
          let rows = tables[table].filter(matches)
          if (limit !== null) rows = rows.slice(0, limit)
          if (singleRow) return { data: rows[0] ? structuredClone(rows[0]) : null, error: rows[0] ? null : { message: 'not found' } }
          return { data: structuredClone(rows), error: null }
        }).then(resolve, reject)
      },
    }
    return query
  },
  storage: {
    from() {
      return {
        async remove(paths) {
          removedPaths.push(...paths)
          return { error: null }
        },
      }
    },
  },
}
const result = await build({ entryPoints: ['src/lib/api.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'mock-supabase', setup(builder) {
    builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'mock' }))
    builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
      export const requireSupabase = () => globalThis.__archiveTestClient;
      export const MAX_FILE_BYTES = 20971520, SIGNED_URL_TTL_SECONDS = 60, SUPABASE_BUCKET = 'course-files';
    ` }))
  } }] })
const { archiveCourse, cleanupFinishedCourses, deleteStudent, restoreStudent } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)

await archiveCourse('c1')
assert.ok(tables.courses.find(course => course.id === 'c1').archived_at, 'course is archived')
assert.ok(tables.students.find(student => student.id === 's1').archived_at, 'student is archived when the last course is archived')
await archiveCourse('c2')
assert.equal(tables.students.find(student => student.id === 's2').archived_at, null, 'student with another active course stays active')
await restoreStudent('s1')
assert.equal(tables.students.find(student => student.id === 's1').archived_at, null, 'student can be restored')
assert.ok(tables.courses.find(course => course.id === 'c1').archived_at, 'restoring a student does not revive old courses')

const finishedStudent = { id: 's3', owner_id: 'owner', archived_at: null }
const finishedCourse = { id: 'c4', owner_id: 'owner', student_id: 's3', purchased_minutes: 60, archived_at: null }
const oldArchivedCourse = { id: 'c5', owner_id: 'owner', student_id: 's3', purchased_minutes: 60, archived_at: '2026-11-01' }
tables.students.push(finishedStudent)
tables.courses.push(finishedCourse, oldArchivedCourse)
const cleaned = await cleanupFinishedCourses('owner', {
  students: [finishedStudent],
  courses: [finishedCourse, oldArchivedCourse],
  rules: [], sessions: [], payments: [], attachments: [],
  logs: [{ course_id: 'c4', actual_minutes: 60 }],
})
assert.equal(cleaned, 2, 'cleanup archives the completed course and finished student')
assert.ok(finishedCourse.archived_at)
assert.ok(finishedStudent.archived_at)
assert.equal(oldArchivedCourse.archived_at, '2026-11-01', 'old archive timestamp is left intact')

const historyStudent = { id: 's4', owner_id: 'owner', archived_at: null }
const historyCourse = { id: 'c6', owner_id: 'owner', student_id: 's4', archived_at: null }
tables.students.push(historyStudent)
tables.courses.push(historyCourse)
tables.lesson_logs.push({ id: 'l1', owner_id: 'owner', course_id: 'c6', actual_minutes: 60 })
tables.payments.push({ id: 'p1', owner_id: 'owner', course_id: 'c6', amount_baht: 4000 })
tables.attachments.push({ id: 'a1', owner_id: 'owner', course_id: 'c6', storage_path: 'owner/c6/example.pdf' })
await deleteStudent('s4', ['c6'])
assert.equal(tables.students.some(student => student.id === 's4'), false, 'student with history can be permanently deleted')
assert.equal(tables.lesson_logs.some(log => log.course_id === 'c6'), false, 'lesson history is cleared before the student cascade')
assert.equal(tables.payments.some(payment => payment.course_id === 'c6'), false, 'payment history is cleared before the student cascade')
assert.deepEqual(removedPaths, ['owner/c6/example.pdf'], 'course files are removed with the student')
delete globalThis.__archiveTestClient
console.log('PASS: course archive auto-archives the last student, restore keeps old courses archived, finished cleanup works, and permanent student delete clears history and files')
