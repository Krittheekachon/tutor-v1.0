import { calculateStudentStats, type StudentStats } from './calc'
import { formatScheduleList, formatThaiDate, todayKey } from './date'
import type { AppData, ScheduleRule, Student } from './types'

export type StudentSort = 'name' | 'remaining-desc' | 'remaining-asc' | 'end-asc' | 'end-desc'

export interface StudentListRow {
  student: Student
  courseId: string | null
  courseSubject: string | null
  subjects: string[]
  schedule: string
  rules: ScheduleRule[]
  stats: StudentStats
  paused: boolean
  endDate: string | null
  endLabel: string
}

export function studentListRows(data: AppData, options: {
  archived: boolean; paused?: boolean; search: string; weekday: string; subject: string; sort: StudentSort
}) {
  const query = options.search.trim().toLocaleLowerCase('th')
  const hasFilters = Boolean(options.weekday || options.subject)
  const today = todayKey()
  const matchesView = (student: Student) => {
    if (options.archived) return Boolean(student.archived_at)
    if (options.paused) return !student.archived_at && Boolean(student.paused_at)
    return !student.archived_at && !student.paused_at
  }
  return data.students.filter(matchesView)
    .filter(student => !query || student.nickname.toLocaleLowerCase('th').includes(query))
    .flatMap((student): StudentListRow[] => {
      const courses = data.courses.filter(course => course.student_id === student.id &&
        (student.archived_at || !course.archived_at) &&
        (!options.subject || course.subject === options.subject) &&
        (!options.weekday || data.rules.some(rule => rule.course_id === course.id && rule.active &&
          (!rule.effective_to || rule.effective_to >= today) && rule.weekday === Number(options.weekday))))
      if (courses.length === 0) {
        if (hasFilters) return []
        const paused = Boolean(!student.archived_at && student.paused_at)
        return [{
          student, courseId: null, courseSubject: null, subjects: [], schedule: 'ยังไม่ตั้งตาราง',
          rules: [], stats: calculateStudentStats([], data.logs, data.sessions, data.payments), paused, endDate: null,
          endLabel: paused ? 'หยุดเรียนชั่วคราว' : 'ยังประเมินไม่ได้',
        }]
      }
      return courses.map(course => {
        const rules = data.rules.filter(rule => rule.course_id === course.id && rule.active &&
          (!rule.effective_to || rule.effective_to >= today))
        const stats = calculateStudentStats([course], data.logs, data.sessions, data.payments)
        const paused = Boolean(!student.archived_at && (student.paused_at || course.paused_at))
        const endDate = stats.completionDate ?? (paused || !stats.canEstimate ? null : stats.estimatedEndDate)
        return {
          student, courseId: course.id, courseSubject: course.subject, subjects: [course.subject],
          schedule: formatScheduleList(rules), rules, stats, paused, endDate,
          endLabel: endDate ? formatThaiDate(endDate) : paused ? 'หยุดเรียนชั่วคราว' : 'ยังประเมินไม่ได้',
        }
      })
    }).sort((a, b) => {
      const byName = () => a.student.nickname.localeCompare(b.student.nickname, 'th') ||
        (a.courseSubject ?? '').localeCompare(b.courseSubject ?? '', 'th') ||
        (a.courseId ?? '').localeCompare(b.courseId ?? '')
      if (options.sort === 'remaining-desc') return b.stats.remainingMinutes - a.stats.remainingMinutes || byName()
      if (options.sort === 'remaining-asc') return a.stats.remainingMinutes - b.stats.remainingMinutes || byName()
      if (options.sort === 'end-asc' || options.sort === 'end-desc') {
        if (!a.endDate || !b.endDate) return a.endDate ? -1 : b.endDate ? 1 : byName()
        return a.endDate.localeCompare(b.endDate) * (options.sort === 'end-asc' ? 1 : -1) || byName()
      }
      return byName()
    })
}
