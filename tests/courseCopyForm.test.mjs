import assert from 'node:assert/strict'
import { build } from 'esbuild'
import puppeteer from 'puppeteer-core'

const fixture = {
  students: [{ id: 'student', owner_id: 'owner', nickname: 'นักเรียน', color_hex: '#f3a8c0', archived_at: null }],
  courses: [{ id: 'old', owner_id: 'owner', student_id: 'student', subject: 'คณิตศาสตร์', start_date: '2026-11-01', content: 'เนื้อหาเดิม', purchased_minutes: 480, price_baht: 4000, archived_at: '2026-12-28' }],
  rules: [{ id: 'rule', owner_id: 'owner', course_id: 'old', weekday: 3, start_time: '17:00:00', end_time: '18:30:00', effective_from: '2026-11-01', effective_to: null, active: true }],
  logs: [], sessions: [], payments: [],
  attachments: [
    { id: 'file', owner_id: 'owner', course_id: 'old', storage_path: 'owner/old/a.pdf', file_name: 'a.pdf', mime_type: 'application/pdf', size_bytes: 100, created_at: '' },
    { id: 'note', owner_id: 'owner', course_id: 'old', storage_path: 'owner/old/notes/session/n.pdf', file_name: 'n.pdf', mime_type: 'application/pdf', size_bytes: 100, created_at: '' },
  ],
}
const bundle = await build({ stdin: { contents: `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {CourseFormModal} from './src/components/CourseFormModal';
  import {ToastProvider} from './src/components/ui';
  const student = window.fixture.students[0];
  createRoot(document.getElementById('root')).render(<ToastProvider><CourseFormModal open mode="add" student={student} onClose={() => {}} /></ToastProvider>);
`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'fixture', setup(builder) {
    builder.onResolve({ filter: /AppDataContext$/ }, () => ({ path: 'context', namespace: 'fixture' }))
    builder.onResolve({ filter: /lib\/api$/ }, () => ({ path: 'api', namespace: 'fixture' }))
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: path === 'context'
      ? `window.fixture = ${JSON.stringify(fixture)}; export const useAppData = () => ({data: window.fixture, ownerId: 'owner', refresh: async () => true});`
      : `export const createCourse = async input => { window.created = input; return 'new-course'; };
         export const updateCourse = async input => { window.updated = input; };
         export const validateAttachmentFile = () => null;` }))
  } }] })
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
try {
  const page = await browser.newPage()
  page.on('pageerror', error => console.log('PAGEERROR', error.message))
  await page.setContent('<html><body><div id="root"></div></body></html>')
  await page.evaluate(() => {
    if (!crypto.randomUUID) {
      Object.defineProperty(crypto, 'randomUUID', {
        configurable: true,
        value: () => `00000000-0000-4000-8000-${Math.random().toString(16).slice(2).padEnd(12, '0').slice(0, 12)}`,
      })
    }
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.waitForSelector('#course-copy-source')

  await page.select('#course-copy-source', 'old')
  await page.waitForFunction(() => document.querySelector('#course-subject').value === 'คณิตศาสตร์')
  const form = await page.evaluate(() => ({
    subject: document.querySelector('#course-subject').value,
    content: document.querySelector('#course-content').value,
    hours: document.querySelector('#course-hours').value,
    price: document.querySelector('#course-price').value,
    slots: [...document.querySelectorAll('.slot-row')].map(row => ({
      weekday: row.querySelector('select').value,
      times: [...row.querySelectorAll('.time-input')].map(input => input.value),
    })),
    copyFiles: document.querySelector('.copy-files-option input')?.checked,
    copyLabel: document.querySelector('.copy-files-option')?.textContent.trim(),
  }))
  assert.equal(form.subject, 'คณิตศาสตร์')
  assert.equal(form.content, '', 'course content is not copied')
  assert.equal(form.hours, '8')
  assert.equal(form.price, '4000')
  assert.deepEqual(form.slots, [{ weekday: '3', times: ['17:00', '18:30'] }])
  assert.equal(form.copyFiles, true)
  assert.equal(form.copyLabel, 'คัดลอกไฟล์แนบ 1 ไฟล์')

  await page.$eval('#course-form', form => form.requestSubmit())
  await page.waitForFunction(() => Boolean(window.created))
  const created = await page.evaluate(() => window.created)
  assert.equal(created.copyFromCourseId, 'old')
  assert.equal(created.copyAttachments, true)
  assert.equal(created.archiveSourceCourseId, undefined)
  assert.deepEqual(created.slots.map(({ weekday, start_time, end_time }) => ({ weekday, start_time, end_time })), [{ weekday: 3, start_time: '17:00', end_time: '18:30' }])
  assert.equal(created.content, '')
  console.log('PASS: add-course form can copy subject, schedule and course files from an archived course')
} finally { await browser.close() }
