import assert from 'node:assert/strict'
import { build } from 'esbuild'
import puppeteer from 'puppeteer-core'

const fixture = {
  students: [{ id: 'student', owner_id: 'owner', nickname: 'นักเรียน', color_hex: '#f3a8c0', archived_at: null }],
  courses: [{ id: 'course', owner_id: 'owner', student_id: 'student', subject: 'เคมี', start_date: '2026-11-01', content: 'บทเดิม', purchased_minutes: 480, price_baht: 4000, archived_at: null }],
  rules: [{ id: 'rule', owner_id: 'owner', course_id: 'course', weekday: 1, start_time: '17:00:00', end_time: '18:30:00', effective_from: '2026-11-01', effective_to: null, active: true }],
  logs: [{ id: 'log', owner_id: 'owner', session_id: 'taught', course_id: 'course', taught_on: '2026-12-28', actual_minutes: 480, created_at: '', updated_at: '' }],
  sessions: [], payments: [],
  attachments: [
    { id: 'file', owner_id: 'owner', course_id: 'course', storage_path: 'owner/course/a.pdf', file_name: 'a.pdf', mime_type: 'application/pdf', size_bytes: 100, created_at: '' },
    { id: 'note', owner_id: 'owner', course_id: 'course', storage_path: 'owner/course/notes/taught/n.pdf', file_name: 'n.pdf', mime_type: 'application/pdf', size_bytes: 100, created_at: '' },
  ],
}
const bundle = await build({ stdin: { contents: `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {CourseCompletionPrompt} from './src/components/CourseCompletionPrompt';
  import {ToastProvider} from './src/components/ui';
  createRoot(document.getElementById('root')).render(<ToastProvider><CourseCompletionPrompt /></ToastProvider>);
`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'fixture', setup(builder) {
    builder.onResolve({ filter: /AppDataContext$/ }, () => ({ path: 'context', namespace: 'fixture' }))
    builder.onResolve({ filter: /lib\/api$/ }, () => ({ path: 'api', namespace: 'fixture' }))
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: path === 'context'
      ? `window.fixture = ${JSON.stringify(fixture)}; export const useAppData = () => ({data: window.fixture, ownerId: 'owner', refresh: async () => true});`
      : `export const archiveCourse = async id => { window.archived = id; window.fixture.courses[0].archived_at = 'now'; };
         export const createCourse = async input => { window.created = input; return 'new-course'; };
         export const updateCourse = async input => { window.updated = input; };
         export const validateAttachmentFile = () => null;` }))
  } }] })
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
try {
  const page = await browser.newPage()
  page.on('pageerror', error => console.log('PAGEERROR', error.message))
  page.on('console', message => { if (message.type() === 'error') console.log('CONSOLE', message.text()) })
  await page.setContent('<html><body><div id="root"></div></body></html>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.waitForSelector('[role="dialog"]')
  const click = label => page.evaluate(label => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === label).click(), label)

  await click('ต่อคอร์ส')
  await page.waitForSelector('#course-form')
  const form = await page.evaluate(() => ({
    subject: document.querySelector('#course-subject').value,
    startDate: document.querySelector('#course-start-date').value,
    content: document.querySelector('#course-content').value,
    hours: document.querySelector('#course-hours').value,
    price: document.querySelector('#course-price').value,
    slots: [...document.querySelectorAll('.slot-row')].map(row => ({
      weekday: row.querySelector('select').value,
      times: [...row.querySelectorAll('.time-input')].map(input => input.value),
    })),
    copyFiles: document.querySelector('.copy-files-option input').checked,
    copyLabel: document.querySelector('.copy-files-option').textContent.trim(),
    plan: document.querySelector('.course-plan')?.textContent.trim(),
  }))
  assert.equal(form.subject, 'เคมี')
  assert.match(form.startDate, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(form.content, '', 'old teaching content is not copied')
  assert.equal(form.hours, '8', 'old hours start as the editable default')
  assert.equal(form.price, '4000')
  assert.deepEqual(form.slots, [{ weekday: '1', times: ['17:00', '18:30'] }])
  assert.equal(form.copyFiles, true)
  assert.equal(form.copyLabel, 'คัดลอกไฟล์แนบ 1 ไฟล์', 'only course-level files are copied, not note files')
  assert.match(form.plan, /คาดว่าจบ/)

  await page.$eval('#course-hours', (input) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setValue.call(input, '10')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.$eval('#course-start-date', (input) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setValue.call(input, '2027-01-05')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.$eval('#course-form', (form) => form.requestSubmit())
  await page.waitForFunction(() => Boolean(window.created))
  const created = await page.evaluate(() => window.created)
  assert.equal(created.copyFromCourseId, 'course')
  assert.equal(created.archiveSourceCourseId, 'course')
  assert.equal(created.copyAttachments, true)
  assert.equal(created.purchasedMinutes, 600)
  assert.equal(created.priceBaht, 4000)
  assert.equal(created.startDate, '2027-01-05')
  assert.equal(created.content, '')
  assert.deepEqual(created.slots.map(({ weekday, start_time, end_time }) => ({ weekday, start_time, end_time })), [{ weekday: 1, start_time: '17:00', end_time: '18:30' }])
  assert.equal(await page.evaluate(() => window.archived), undefined, 'continuation archives the old course through the create call')
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  await page.close()

  const finishPage = await browser.newPage()
  await finishPage.setContent('<html><body><div id="root"></div></body></html>')
  await finishPage.addScriptTag({ content: bundle.outputFiles[0].text })
  await finishPage.waitForSelector('[role="dialog"]')
  await finishPage.evaluate(() => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'จบคอร์สและเก็บเข้าคลัง').click())
  await finishPage.waitForFunction(() => window.archived === 'course')
  assert.deepEqual(await finishPage.evaluate(() => window.fixture.logs), fixture.logs)
  await finishPage.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  await finishPage.close()
  console.log('PASS: completion offers continuation or archive; continuation prefills old subject/schedule/files, takes new hours/start date, and creates a new course while archiving the old one')
} finally { await browser.close() }
