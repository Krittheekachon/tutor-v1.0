import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'

const session = (id, date) => ({
  id, owner_id: 'owner', course_id: 'course', rule_id: null, kind: 'regular',
  recurrence_key: id, session_date: date, start_time: '09:00', end_time: '10:00',
  original_date: date, original_start_time: '09:00', original_end_time: '10:00',
  status: 'scheduled', note: '',
})
const tables = {
  students: [{ id: 'student', owner_id: 'owner', archived_at: null, paused_at: null }],
  courses: [{
    id: 'course', owner_id: 'owner', student_id: 'student', subject: 'คณิตศาสตร์',
    start_date: '2026-11-01', purchased_minutes: 480, price_baht: 4000,
    archived_at: null, paused_at: null,
  }],
  schedule_rules: [],
  sessions: [session('taught', '2026-11-10'), session('past', '2026-11-12'), session('future', '2026-11-15')],
  lesson_logs: [{
    id: 'log', owner_id: 'owner', session_id: 'taught', course_id: 'course',
    taught_on: '2026-11-10', actual_minutes: 60,
  }],
  payments: [],
  attachments: [],
}
const authUser = { user_metadata: {} }
const originalDate = globalThis.Date
globalThis.Date = class extends originalDate {
  constructor(...args) { super(...(args.length ? args : ['2026-11-14T05:00:00Z'])) }
}
globalThis.__pauseTestClient = { from(table) {
  let operation = 'select', values, filters = [], start = 0, end = 999, sortKey, limit = null, singleRow = false
  const query = {
    select() { return query },
    eq(key, value) { filters.push(row => row[key] === value); return query },
    is(key, value) { filters.push(row => value === null ? row[key] == null : row[key] === value); return query },
    in(key, list) { filters.push(row => list.includes(row[key])); return query },
    order(key) { sortKey = key; return query },
    range(a, b) { start = a; end = b; return query },
    limit(count) { limit = count; return query },
    single() { singleRow = true; return query },
    update(next) { operation = 'update'; values = next; return query },
    delete() { operation = 'delete'; return query },
    insert(value) { operation = 'insert'; values = value; return query },
    upsert(value) { operation = 'upsert'; values = value; return query },
    then(resolve, reject) {
      return Promise.resolve().then(() => {
        const matches = row => filters.every(filter => filter(row))
        if (operation === 'update') tables[table].filter(matches).forEach(row => Object.assign(row, values))
        if (operation === 'delete') tables[table] = tables[table].filter(row => !matches(row))
        if (operation === 'insert' || operation === 'upsert') {
          for (const row of values) {
            if (operation === 'upsert' && tables[table].some(item => item.recurrence_key === row.recurrence_key)) continue
            tables[table].push({ id: randomUUID(), ...row })
          }
        }
        let rows = tables[table].filter(matches)
        if (sortKey) rows.sort((a, b) => String(a[sortKey]).localeCompare(String(b[sortKey])))
        rows = rows.slice(start, end + 1)
        if (limit !== null) rows = rows.slice(0, limit)
        if (singleRow) return { data: rows[0] ? structuredClone(rows[0]) : null, error: rows[0] ? null : { message: 'not found' } }
        return { data: structuredClone(rows), error: null }
      }).then(resolve, reject)
    },
  }
  return query
},
  auth: {
    async getUser() { return { data: { user: authUser }, error: null } },
    async updateUser({ data }) { authUser.user_metadata = data; return { data: { user: authUser }, error: null } },
  },
}

try {
  const result = await build({ entryPoints: ['src/lib/api.ts'], bundle: true, write: false,
    platform: 'node', format: 'esm', plugins: [{ name: 'mock-supabase', setup(builder) {
      builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'mock' }))
      builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
        export const requireSupabase = () => globalThis.__pauseTestClient;
        export const MAX_FILE_BYTES = 20971520, SIGNED_URL_TTL_SECONDS = 60, SUPABASE_BUCKET = 'course-files';
      ` }))
    } }] })
  const {
    archiveCourse, loadAllData, pauseCourse, pauseStudent, resumeCourse, resumeStudent,
  } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
  const sessionIds = async () => (await loadAllData('owner')).sessions.map(item => item.id).sort()

  assert.deepEqual(await sessionIds(), ['future', 'past', 'taught'], 'active course shows past, taught and future appointments')
  await pauseCourse('course')
  assert.ok(authUser.user_metadata.tutorNotePauseStateV1?.courses.course, 'course pause timestamp is stored in account metadata')
  assert.deepEqual(await sessionIds(), ['taught'], 'paused course hides future appointments but keeps taught history')
  await resumeCourse('course')
  assert.equal(authUser.user_metadata.tutorNotePauseStateV1?.courses.course, undefined, 'course resume clears pause timestamp')
  assert.deepEqual(await sessionIds(), ['future', 'past', 'taught'])

  await pauseStudent('student')
  assert.ok(authUser.user_metadata.tutorNotePauseStateV1?.students.student, 'student pause timestamp is stored in account metadata')
  assert.deepEqual(await sessionIds(), ['taught'], 'paused student hides future appointments for all courses')
  await resumeStudent('student')
  assert.equal(authUser.user_metadata.tutorNotePauseStateV1?.students.student, undefined, 'student resume clears pause timestamp')
  assert.deepEqual(await sessionIds(), ['future', 'past', 'taught'])

  await archiveCourse('course')
  assert.ok(tables.courses[0].archived_at, 'course is archived')
  assert.ok(tables.students[0].archived_at, 'last active course archives the student')
  assert.deepEqual(await sessionIds(), ['past', 'taught'], 'archived student and course keep past history on the calendar even when lessons were not logged')
  console.log('PASS: student and course pause hide future appointments, resume restores them, and archive keeps past history')
} finally {
  globalThis.Date = originalDate
  delete globalThis.__pauseTestClient
}
