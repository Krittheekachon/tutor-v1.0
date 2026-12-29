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
  endDate: string | null
  endLabel: string
  courseCount: number
}

export function studentListRows(data: AppData, options: {
  archived: boolean; search: string; weekday: string; subject: string; sort: StudentSort
}) {
  const query = options.search.trim().toLocaleLowerCase('th')
  const hasFilters = Boolean(options.weekday || options.subject)
  const today = todayKey()
  return data.students.filter(student => Boolean(student.archived_at) === options.archived)
    .filter(student => !query || student.nickname.toLocaleLowerCase('th').includes(query))
    .flatMap((student): StudentListRow[] => {
      const courses = data.courses.filter(course => course.student_id === student.id &&
        (student.archived_at || !course.archived_at) &&
        (!options.subject || course.subject === options.subject) &&
        (!options.weekday || data.rules.some(rule => rule.course_id === course.id && rule.active &&
          (!rule.effective_to || rule.effective_to >= today) && rule.weekday === Number(options.weekday))))
      if (courses.length === 0) {
        if (hasFilters) return []
        return [{
          student, courseId: null, courseSubject: null, subjects: [], schedule: 'ยังไม่ตั้งตาราง',
          rules: [], stats: calculateStudentStats([], data.logs, data.sessions, data.payments), endDate: null,
          endLabel: 'ยังประเมินไม่ได้', courseCount: 0,
        }]
      }
      return courses.map(course => {
        const rules = data.rules.filter(rule => rule.course_id === course.id && rule.active &&
          (!rule.effective_to || rule.effective_to >= today))
        const stats = calculateStudentStats([course], data.logs, data.sessions, data.payments)
        const endDate = stats.completionDate ?? (stats.canEstimate ? stats.estimatedEndDate : null)
        return {
          student, courseId: course.id, courseSubject: course.subject, subjects: [course.subject],
          schedule: formatScheduleList(rules), rules, stats, endDate,
          endLabel: endDate ? formatThaiDate(endDate) : 'ยังประเมินไม่ได้', courseCount: courses.length,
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
