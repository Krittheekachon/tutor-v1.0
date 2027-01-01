import { useState } from 'react'
import { archiveCourse } from '../lib/api'
import { toThaiError } from '../lib/errors'
import { useAppData } from '../state/AppDataContext'
import { CourseFormModal } from './CourseFormModal'
import { Button, Modal, useToast } from './ui'

export function CourseCompletionPrompt() {
  const { data, refresh } = useAppData()
  const { pushToast } = useToast()
  const [dismissed, setDismissed] = useState<string[]>([])
  const [continuing, setContinuing] = useState(false)
  const [busy, setBusy] = useState(false)
  const course = data?.courses.find(item => !item.archived_at && !item.paused_at && !dismissed.includes(item.id) &&
    !data.students.find(student => student.id === item.student_id)?.archived_at &&
    !data.students.find(student => student.id === item.student_id)?.paused_at &&
    item.purchased_minutes > 0 && data.logs.filter(log => log.course_id === item.id)
      .reduce((sum, log) => sum + log.actual_minutes, 0) >= item.purchased_minutes)
  const student = data?.students.find(item => item.id === course?.student_id)
  if (!course || !student) return null
  const dismiss = () => { setDismissed(ids => [...ids, course.id]); setContinuing(false) }
  async function finish() {
    if (busy || !course) return
    setBusy(true)
    try {
      await archiveCourse(course.id)
      const refreshed = await refresh()
      pushToast(refreshed ? 'จบคอร์สและเก็บเข้าคลังแล้ว ประวัติยังอยู่ครบ' : 'เก็บเข้าคลังแล้ว แต่รีเฟรชข้อมูลไม่สำเร็จ', refreshed ? 'success' : 'warning')
      dismiss()
    } catch (error) { pushToast(toThaiError(error), 'error') }
    finally { setBusy(false) }
  }
  return <>
    <Modal open={!continuing} onClose={dismiss} busy={busy} title="สอนครบคอร์สแล้ว" subtitle={`${student.nickname} • ${course.subject}`} icon="check" size="md"
      footer={<>
        <Button variant="secondary" icon="archive" loading={busy} onClick={() => void finish()}>จบคอร์สและเก็บเข้าคลัง</Button>
        <Button icon="repeat" disabled={busy} onClick={() => setContinuing(true)}>ต่อคอร์ส</Button>
      </>}>
      <p>ต่อคอร์สเพื่อเริ่มเทอมใหม่ด้วยชั่วโมงและวันเริ่มใหม่ หรือจบคอร์สเพื่อเก็บประวัติไว้</p>
    </Modal>
    <CourseFormModal open={continuing} mode="continue" course={course} student={student} onClose={() => setContinuing(false)} onSaved={dismiss} />
  </>
}
