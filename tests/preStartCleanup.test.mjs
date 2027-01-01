import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'

const makeSession = (id, overrides = {}) => ({
  id,
  owner_id: 'owner',
  course_id: 'course',
  rule_id: 'rule',
  kind: 'regular',
  recurrence_key: `rule:${id}`,
  session_date: '2027-01-03',
  start_time: '13:00',
  end_time: '15:00',
  original_date: '2027-01-03',
  original_start_time: '13:00',
  original_end_time: '15:00',
  status: 'scheduled',
  note: '',
  ...overrides,
})

const tables = {
  students: [],
  courses: [{
    id: 'course', owner_id: 'owner', student_id: 'student', subject: 'คณิตศาสตร์',
    start_date: '2027-01-10', purchased_minutes: 720, price_baht: 4000, archived_at: null,
  }],
  schedule_rules: [{
    id: 'rule', owner_id: 'owner', course_id: 'course', weekday: 7,
    start_time: '13:00', end_time: '15:00', effective_from: '2027-01-10', active: true,
  }],
  sessions: [
    makeSession('stale-regular'),
    makeSession('stale-note', { note: 'ต้องเก็บ' }),
    makeSession('stale-file'),
    makeSession('stale-moved', { status: 'moved' }),
    makeSession('stale-extra', { kind: 'extra', rule_id: null }),
    makeSession('stale-taught'),
    makeSession('valid', { session_date: '2027-01-10', recurrence_key: 'rule:2027-01-10' }),
  ],
  lesson_logs: [{
    id: 'log', owner_id: 'owner', session_id: 'stale-taught', course_id: 'course',
    taught_on: '2027-01-03', actual_minutes: 60,
  }],
  payments: [],
  attachments: [{
    id: 'att-file', owner_id: 'owner', course_id: 'course',
    storage_path: 'owner/course/notes/stale-file/file.pdf', file_name: 'file.pdf',
  }],
}

const originalDate = globalThis.Date
globalThis.Date = class extends originalDate {
  constructor(...args) { super(...(args.length ? args : ['2026-12-29T05:00:00Z'])) }
}
const cleanupAuthUser = { user_metadata: {} }
globalThis.__preStartCleanupClient = {
  auth: {
    async getUser() { return { data: { user: cleanupAuthUser }, error: null } },
    async updateUser({ data }) { cleanupAuthUser.user_metadata = data; return { data: { user: cleanupAuthUser }, error: null } },
  },
  from(table) {
  let operation = 'select', values, filters = [], start = 0, end = 999, sortKey
  const query = {
    select() { return query },
    eq(key, value) { filters.push(row => row[key] === value); return query },
    in(key, list) { filters.push(row => list.includes(row[key])); return query },
    gte(key, value) { filters.push(row => row[key] >= value); return query },
    lt(key, value) { filters.push(row => row[key] < value); return query },
    order(key) { sortKey = key; return query },
    range(a, b) { start = a; end = b; return query },
    update(value) { operation = 'update'; values = value; return query },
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
        return { data: structuredClone(rows.slice(start, end + 1)), error: null }
      }).then(resolve, reject)
    },
  }
  return query
} }

try {
  const result = await build({ entryPoints: ['src/lib/api.ts'], bundle: true, write: false,
    platform: 'node', format: 'esm', plugins: [{ name: 'mock-supabase', setup(builder) {
      builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'mock' }))
      builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
        export const requireSupabase = () => globalThis.__preStartCleanupClient;
        export const MAX_FILE_BYTES = 20971520, SIGNED_URL_TTL_SECONDS = 60, SUPABASE_BUCKET = 'course-files';
      ` }))
    } }] })
  const { loadAllData } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
  const data = await loadAllData('owner')

  assert.ok(!tables.sessions.some(row => row.id === 'stale-regular'), 'stale scheduled regular session is deleted from storage')
  for (const id of ['stale-note', 'stale-file', 'stale-moved', 'stale-extra', 'stale-taught']) {
    assert.ok(tables.sessions.some(row => row.id === id), `keep protected session ${id}`)
  }
  assert.ok(!data.sessions.some(row => row.id === 'stale-regular'))
  assert.ok(!data.sessions.some(row => row.id === 'stale-note'))
  assert.ok(!data.sessions.some(row => row.id === 'stale-file'))
  assert.ok(data.sessions.some(row => row.id === 'stale-moved'))
  assert.ok(data.sessions.some(row => row.id === 'stale-extra'))
  assert.ok(data.sessions.some(row => row.id === 'stale-taught'))
  console.log('PASS: pre-start cleanup deletes only safe stale sessions and preserves noted, filed, moved, extra and taught records')
} finally {
  globalThis.Date = originalDate
  delete globalThis.__preStartCleanupClient
}
