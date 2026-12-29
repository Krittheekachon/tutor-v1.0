import assert from 'node:assert/strict'
import { build } from 'esbuild'

const tables = {
  courses: [{ id: 'course', owner_id: 'owner', student_id: 'student', subject: 'คณิตศาสตร์', start_date: '2026-12-29', content: 'old', purchased_minutes: 480, price_baht: 4000, archived_at: null }],
  schedule_rules: [
    { id: 'rule-active', owner_id: 'owner', course_id: 'course', weekday: 1, start_time: '17:00', end_time: '18:30', effective_from: '2026-12-29', effective_to: null, active: true },
    { id: 'rule-old', owner_id: 'owner', course_id: 'course', weekday: 1, start_time: '17:00', end_time: '18:30', effective_from: '2026-12-01', effective_to: '2026-12-28', active: false },
  ],
  sessions: [
    { id: 'old-unlogged', course_id: 'course', session_date: '2026-12-29', start_time: '17:00', end_time: '18:30' },
    { id: 'old-logged', course_id: 'course', session_date: '2026-12-30', start_time: '17:00', end_time: '18:30' },
    { id: 'before-new-start', course_id: 'course', session_date: '2027-01-04', start_time: '17:00', end_time: '18:30' },
    { id: 'keep-future', course_id: 'course', session_date: '2027-01-11', start_time: '17:00', end_time: '18:30' },
  ],
  lesson_logs: [{ id: 'log', course_id: 'course', session_id: 'old-logged', actual_minutes: 60 }],
  students: [], payments: [], attachments: [],
}
globalThis.__startDateTestClient = { from(table) {
  let operation = 'select', values, filters = [], sortKey, sortAscending = true, start = 0, end = 999, singleRow = false
  const matches = row => filters.every(filter => filter(row))
  const query = {
    select() { return query },
    eq(key, value) { filters.push(row => row[key] === value); return query },
    in(key, list) { filters.push(row => list.includes(row[key])); return query },
    lt(key, value) { filters.push(row => row[key] < value); return query },
    order(key, options = {}) { sortKey = key; sortAscending = options.ascending !== false; return query },
    range(a, b) { start = a; end = b; return query },
    single() { singleRow = true; return query },
    update(next) { operation = 'update'; values = next; return query },
    delete() { operation = 'delete'; return query },
    then(resolve, reject) {
      return Promise.resolve().then(() => {
        if (operation === 'update') tables[table].filter(matches).forEach(row => Object.assign(row, values))
        if (operation === 'delete') tables[table] = tables[table].filter(row => !matches(row))
        let rows = tables[table].filter(matches)
        if (sortKey) rows.sort((a, b) => (String(a[sortKey]).localeCompare(String(b[sortKey])) * (sortAscending ? 1 : -1)))
        rows = rows.slice(start, end + 1)
        if (singleRow) return { data: rows[0] ? structuredClone(rows[0]) : null, error: rows[0] ? null : { message: 'not found' } }
        return { data: structuredClone(rows), error: null }
      }).then(resolve, reject)
    },
  }
  return query
} }
const result = await build({ entryPoints: ['src/lib/api.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'mock-supabase', setup(builder) {
    builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'mock' }))
    builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
      export const requireSupabase = () => globalThis.__startDateTestClient;
      export const MAX_FILE_BYTES = 20971520, SIGNED_URL_TTL_SECONDS = 60, SUPABASE_BUCKET = 'course-files';
    ` }))
  } }] })
const { updateCourse } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)

await updateCourse({
  ownerId: 'owner', courseId: 'course', subject: 'คณิตศาสตร์', startDate: '2027-01-10',
  content: 'new', purchasedMinutes: 480, priceBaht: 4000, file: null,
})
assert.equal(tables.courses[0].start_date, '2027-01-10')
assert.equal(tables.courses[0].content, 'new')
assert.equal(tables.schedule_rules.find(rule => rule.id === 'rule-active').effective_from, '2027-01-10', 'active schedule starts on the new date')
assert.equal(tables.schedule_rules.find(rule => rule.id === 'rule-old').effective_from, '2026-12-01', 'history rule stays unchanged')
assert.deepEqual(tables.sessions.map(session => session.id), ['old-logged', 'keep-future'], 'unlogged sessions before the new start are removed while taught and later sessions survive')
assert.deepEqual(tables.lesson_logs, [{ id: 'log', course_id: 'course', session_id: 'old-logged', actual_minutes: 60 }])
delete globalThis.__startDateTestClient
console.log('PASS: editing a course start date moves the active schedule and removes only unlogged sessions before the new start')
