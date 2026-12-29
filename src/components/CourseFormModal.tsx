import { useEffect, useState, type FormEvent } from 'react'
import { createCourse, updateCourse } from '../lib/api'
import { attachmentSessionId } from '../lib/attachments'
import { calculateCourseStats } from '../lib/calc'
import { estimateNewCoursePlan } from '../lib/courseLifecycle'
import { addDaysKey, formatThaiDate, todayKey, weekdayFromDateKey } from '../lib/date'
import { toThaiError } from '../lib/errors'
import { validateSlots } from '../lib/schedule'
import { useAppData } from '../state/AppDataContext'
import type { Course, ScheduleSlotInput, Student } from '../lib/types'
import { FilePickerField } from './FilePickerField'
import { makeEmptySlot, ScheduleSlotsEditor } from './ScheduleSlotsEditor'
import { Button, Field, Icon, Modal, useToast } from './ui'

function rulesToSlots(
  rules: Array<{ weekday: number; start_time: string; end_time: string }>,
): ScheduleSlotInput[] {
  return [...rules]
    .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time))
    .map((rule) => ({
      weekday: rule.weekday,
      start_time: rule.start_time.slice(0, 5),
      end_time: rule.end_time.slice(0, 5),
    }))
}

export function CourseFormModal({
  open,
  mode,
  student,
  course,
  onClose,
  onSaved,
}: {
  open: boolean
  mode: 'add' | 'edit' | 'continue'
  student: Student
  course?: Course | null
  onClose: () => void
  onSaved?: (courseId: string) => void
}) {
  const { data, ownerId, refresh } = useAppData()
  const { pushToast } = useToast()
  const [subject, setSubject] = useState('')
  const [startDate, setStartDate] = useState(todayKey())
  const [content, setContent] = useState('')
  const [hours, setHours] = useState('8')
  const [price, setPrice] = useState('4000')
  const [slots, setSlots] = useState<ScheduleSlotInput[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [copySourceId, setCopySourceId] = useState('')
  const [copyFiles, setCopyFiles] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)

  const existingAttachments = course
    ? (data?.attachments ?? []).filter((attachment) => attachment.course_id === course.id).length
    : 0

  useEffect(() => {
    if (!open) return
    const today = todayKey()
    const sourceCourse = mode === 'continue' && course ? course : null
    let continueStart = today
    if (sourceCourse) {
      const sourceStats = calculateCourseStats(
        sourceCourse,
        data?.logs ?? [],
        data?.sessions ?? [],
        data?.payments ?? [],
      )
      const afterCompletion = sourceStats.completionDate
        ? addDaysKey(sourceStats.completionDate, 1)
        : today
      continueStart = afterCompletion > today ? afterCompletion : today
    }

    setSubject(sourceCourse ? sourceCourse.subject : course?.subject ?? '')
    setStartDate(sourceCourse ? continueStart : course?.start_date ?? today)
    setContent(mode === 'edit' ? course?.content ?? '' : '')
    setHours(
      course && (mode === 'edit' || mode === 'continue')
        ? String(Number((course.purchased_minutes / 60).toFixed(2)))
        : '8',
    )
    setPrice(course && (mode === 'edit' || mode === 'continue') ? String(Number(course.price_baht)) : '4000')
    if (mode === 'continue' && sourceCourse) {
      setSlots(
        rulesToSlots(
          (data?.rules ?? []).filter((rule) => rule.course_id === sourceCourse.id && rule.active),
        ),
      )
      const fileCount = (data?.attachments ?? []).filter(
        (attachment) => attachment.course_id === sourceCourse.id && !attachmentSessionId(attachment),
      ).length
      setCopyFiles(fileCount > 0)
    } else if (mode === 'add') {
      setSlots([makeEmptySlot(weekdayFromDateKey(today))])
      setCopyFiles(false)
    } else {
      setSlots([])
      setCopyFiles(false)
    }
    setCopySourceId('')
    setFile(null)
    setBusy(false)
    setError(null)
    setFileError(null)
  }, [open, mode, course])

  const previousCourses = mode === 'add'
    ? [...(data?.courses ?? [])]
        .filter((item) => item.student_id === student.id)
        .sort((a, b) => b.start_date.localeCompare(a.start_date))
    : []
  const copySourceCourse = copySourceId
    ? (data?.courses ?? []).find((item) => item.id === copySourceId) ?? null
    : null
  const copySourceAttachmentCount = copySourceCourse
    ? (data?.attachments ?? []).filter(
        (attachment) => attachment.course_id === copySourceCourse.id && !attachmentSessionId(attachment),
      ).length
    : 0
  const continueAttachmentCount = mode === 'continue' && course
    ? (data?.attachments ?? []).filter(
        (attachment) => attachment.course_id === course.id && !attachmentSessionId(attachment),
      ).length
    : 0
  const copiedAttachmentCount = mode === 'continue' ? continueAttachmentCount : copySourceAttachmentCount
  const showCopyFiles = copiedAttachmentCount > 0 && (mode === 'continue' || Boolean(copySourceId))
  const plan = mode !== 'edit' && Number(hours) > 0
    ? estimateNewCoursePlan({
        startDate,
        slots,
        purchasedMinutes: Math.round(Number(hours) * 60),
      })
    : null

  function handleCopySourceChange(nextId: string) {
    setCopySourceId(nextId)
    const source = previousCourses.find((item) => item.id === nextId)
    if (!source) {
      setCopyFiles(false)
      return
    }
    setSubject(source.subject)
    setSlots(
      rulesToSlots(
        (data?.rules ?? []).filter((rule) => rule.course_id === source.id && rule.active),
      ),
    )
    const fileCount = (data?.attachments ?? []).filter(
      (attachment) => attachment.course_id === source.id && !attachmentSessionId(attachment),
    ).length
    setCopyFiles(fileCount > 0)
  }

  function validate(): string | null {
    if (!subject.trim()) return 'กรุณากรอกวิชา'
    if (!startDate) return 'กรุณาเลือกวันที่เริ่ม'
    const hourValue = Number(hours)
    if (!Number.isFinite(hourValue) || hourValue <= 0) return 'เวลาที่ซื้อต้องมากกว่า 0 ชั่วโมง'
    const priceValue = Number(price)
    if (!Number.isFinite(priceValue) || priceValue < 0) return 'ค่าเรียนต้องเป็น 0 บาทขึ้นไป'
    if ((mode === 'add' || mode === 'continue') && slots.length > 0) {
      const slotError = validateSlots(slots)
      if (slotError) return slotError
    }
    if (fileError) return fileError
    return null
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const validationError = validate()
    if (validationError) {
      setError(validationError)
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (mode === 'edit' && course) {
        await updateCourse({
          ownerId,
          courseId: course.id,
          subject,
          startDate,
          content,
          purchasedMinutes: Math.round(Number(hours) * 60),
          priceBaht: Number(price),
          file,
        })
        const refreshed = await refresh()
        pushToast(
          refreshed ? 'แก้ไขคอร์สแล้ว' : 'บันทึกแล้ว แต่รีเฟรชข้อมูลไม่สำเร็จ',
          refreshed ? 'success' : 'warning',
        )
        onSaved?.(course.id)
        onClose()
      } else {
        const sourceCourse = mode === 'continue' ? course : null
        const courseId = await createCourse({
          ownerId,
          studentId: student.id,
          subject,
          startDate,
          content,
          purchasedMinutes: Math.round(Number(hours) * 60),
          priceBaht: Number(price),
          slots,
          file: sourceCourse ? null : file,
          copyFromCourseId: sourceCourse?.id ?? (copySourceId || undefined),
          copyAttachments: sourceCourse ? copyFiles : Boolean(copySourceId) && copyFiles,
          archiveSourceCourseId: sourceCourse?.id,
        })
        const refreshed = await refresh()
        pushToast(
          refreshed
            ? sourceCourse
              ? 'ต่อคอร์สแล้ว — คอร์สเดิมเก็บเข้าคลัง'
              : 'เพิ่มคอร์สใหม่แล้ว'
            : 'บันทึกแล้ว แต่รีเฟรชข้อมูลไม่สำเร็จ',
          refreshed ? 'success' : 'warning',
        )
        onSaved?.(courseId)
        onClose()
      }
    } catch (saveError) {
      setError(toThaiError(saveError))
    } finally {
      setBusy(false)
    }
  }

  const minutePreview = Number(hours) > 0 ? Math.round(Number(hours) * 60) : 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title={mode === 'add' ? `เพิ่มคอร์สให้ ${student.nickname}` : mode === 'continue' ? 'ต่อคอร์ส' : 'แก้ไขรายละเอียดคอร์ส'}
      subtitle={
        mode === 'add'
          ? 'คอร์สใหม่แยกชั่วโมง ค่าเรียน และตารางของตัวเอง'
          : mode === 'continue'
            ? `${student.nickname} • ${course?.subject ?? ''}`
            : 'แก้ข้อมูลคอร์ส ส่วนตารางประจำแก้ได้จากหน้ารายละเอียดคอร์ส'
      }
      icon={mode === 'add' ? 'plus' : mode === 'continue' ? 'repeat' : 'edit'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            ยกเลิก
          </Button>
          <Button type="submit" form="course-form" loading={busy} icon="check">
            {mode === 'add' ? 'เพิ่มคอร์ส' : mode === 'continue' ? 'ยืนยันต่อคอร์ส' : 'บันทึกการแก้ไข'}
          </Button>
        </>
      }
    >
      <form id="course-form" onSubmit={handleSubmit} noValidate>
        <div className="course-form-student">
          <span className="student-color-dot" style={{ backgroundColor: student.color_hex }} />
          <span>{student.nickname}</span>
          <span className="course-form-student-hint">คอร์สจะใช้สีประจำตัวนักเรียนนี้</span>
        </div>

        {mode === 'add' && previousCourses.length > 0 && (
          <div className="form-section form-section-tight">
            <Field
              label="คัดลอกจากคอร์สเดิม"
              htmlFor="course-copy-source"
              hint="คัดลอกวิชา ตารางประจำ และไฟล์แนบ"
            >
              <select
                id="course-copy-source"
                className="input input-select"
                value={copySourceId}
                onChange={(event) => handleCopySourceChange(event.target.value)}
                disabled={busy}
              >
                <option value="">ไม่คัดลอก</option>
                {previousCourses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.subject} • เริ่ม {formatThaiDate(item.start_date)}
                    {item.archived_at ? ' • ในคลัง' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}

        <div className="form-row">
          <Field label="วิชา" htmlFor="course-subject" required>
            <input
              id="course-subject"
              className="input"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder="เช่น ภาษาอังกฤษ ป.6"
              maxLength={120}
              disabled={busy}
            />
          </Field>
          <Field label="วันที่เริ่ม" htmlFor="course-start-date" required>
            <input
              id="course-start-date"
              className="input"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              disabled={busy}
            />
            {startDate && <p className="field-hint">{formatThaiDate(startDate)}</p>}
            {mode === 'edit' && course && startDate && startDate !== course.start_date && (
              <p className="field-hint">
                นัดที่ยังไม่ได้สอนก่อนวันใหม่จะถูกยกออก และตารางประจำจะเริ่มที่วันใหม่
              </p>
            )}
          </Field>
        </div>

        <Field
          label="เนื้อหาการสอน"
          htmlFor="course-content"
          hint="ข้อความนี้จะแสดงใต้ปฏิทินในรายละเอียดของทุกนัด"
        >
          <textarea
            id="course-content"
            className="input textarea"
            rows={3}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="เช่น ปูพื้นฐานไวยากรณ์ + ทำข้อสอบย้อนหลัง"
            maxLength={5000}
            disabled={busy}
          />
        </Field>

        <div className="form-row form-row-2">
          <Field label="เวลาที่ซื้อ (ชั่วโมง)" htmlFor="course-hours" required>
            <div className="input-unit-wrap">
              <input
                id="course-hours"
                className="input"
                type="number"
                min={0.5}
                step={0.5}
                value={hours}
                onChange={(event) => setHours(event.target.value)}
                disabled={busy}
                inputMode="decimal"
              />
              <span className="input-unit">ชม.</span>
            </div>
            {minutePreview > 0 && (
              <p className="field-hint">= {minutePreview.toLocaleString('th-TH')} นาที</p>
            )}
          </Field>
          <Field label="ค่าเรียนต่อคอร์ส (บาท)" htmlFor="course-price" required>
            <div className="input-unit-wrap">
              <input
                id="course-price"
                className="input"
                type="number"
                min={0}
                step={1}
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                disabled={busy}
                inputMode="decimal"
              />
              <span className="input-unit">บาท</span>
            </div>
          </Field>
        </div>

        {mode !== 'continue' && (
          <Field label="ไฟล์แนบการสอน (ไม่บังคับ)">
            <FilePickerField
              file={file}
              onChange={setFile}
              onError={setFileError}
              disabled={busy}
              existingCount={existingAttachments}
            />
            {fileError && <p className="field-error">{fileError}</p>}
          </Field>
        )}

        {showCopyFiles && (
          <label className="copy-files-option">
            <input
              type="checkbox"
              checked={copyFiles}
              onChange={(event) => setCopyFiles(event.target.checked)}
              disabled={busy}
            />
            <span>คัดลอกไฟล์แนบ {copiedAttachmentCount} ไฟล์</span>
          </label>
        )}

        {(mode === 'add' || mode === 'continue') && (
          <div className="form-section form-section-tight">
            <div className="form-section-title">
              <span className="form-step">ตาราง</span>
              <div>
                <h3>ตารางประจำของคอร์สนี้</h3>
                <p>ใส่ตอนนี้หรือเพิ่มภายหลังในรายละเอียดคอร์สก็ได้</p>
              </div>
            </div>
            <ScheduleSlotsEditor slots={slots} onChange={setSlots} disabled={busy} />
          </div>
        )}

        {plan && (
          <div className="course-plan" role="status">
            <Icon name="calendar" size={17} />
            <span>
              {plan.firstSessionDate ? (
                <>
                  นัดแรก {formatThaiDate(plan.firstSessionDate)} • {plan.firstSessionStart}–{plan.firstSessionEnd}
                  {plan.estimatedEndDate ? (
                    <> • คาดว่าจบ {formatThaiDate(plan.estimatedEndDate)} ({plan.sessionCount} นัด)</>
                  ) : plan.shortfallMinutes > 0 ? (
                    <> • ยังประเมินวันจบไม่ได้ (ขาดอีก {plan.shortfallMinutes} นาที)</>
                  ) : null}
                </>
              ) : (
                'เพิ่มตารางประจำเพื่อคำนวณวันจบ'
              )}
            </span>
          </div>
        )}

        {mode === 'edit' && (
          <div className="inline-note">
            <Icon name="repeat" size={16} />
            ต้องการเปลี่ยนวันหรือเวลาเรียนประจำ? ใช้ปุ่ม «แก้ตารางประจำ» ในรายละเอียดคอร์ส
          </div>
        )}

        {error && (
          <div className="form-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        )}

        {error && <p className="retry-note">ค่าที่กรอกยังอยู่ครบ กดบันทึกอีกครั้งเพื่อลองใหม่ได้</p>}
      </form>
    </Modal>
  )
}
