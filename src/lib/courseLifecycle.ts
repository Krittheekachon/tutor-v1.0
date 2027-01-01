import {
  addMonthsKey,
  isValidTime,
  sessionDurationMinutes,
  sessionEndInstant,
  timeToMinutes,
  todayKey,
} from './date'
import { generateRuleDates } from './schedule'
import type { AppData, Course, ScheduleRule, ScheduleSlotInput } from './types'

const PLAN_HORIZON_MONTHS = 36

export interface NewCoursePlan {
  firstSessionDate: string | null
  firstSessionStart: string | null
  firstSessionEnd: string | null
  estimatedEndDate: string | null
  sessionCount: number
  shortfallMinutes: number
}

export function estimateNewCoursePlan(input: {
  startDate: string
  slots: ScheduleSlotInput[]
  purchasedMinutes: number
  now?: Date
}): NewCoursePlan {
  const now = input.now ?? new Date()
  const purchasedMinutes = Number.isFinite(input.purchasedMinutes) ? input.purchasedMinutes : 0
  const empty: NewCoursePlan = {
    firstSessionDate: null,
    firstSessionStart: null,
    firstSessionEnd: null,
    estimatedEndDate: null,
    sessionCount: 0,
    shortfallMinutes: Math.max(0, purchasedMinutes),
  }
  if (!input.startDate || purchasedMinutes <= 0) return empty

  const today = todayKey(now)
  const from = input.startDate > today ? input.startDate : today
  const to = addMonthsKey(today, PLAN_HORIZON_MONTHS)
  if (from > to) return empty

  const slots = input.slots.filter(
    (slot) =>
      Number.isInteger(slot.weekday) &&
      slot.weekday >= 1 &&
      slot.weekday <= 7 &&
      isValidTime(slot.start_time) &&
      isValidTime(slot.end_time) &&
      timeToMinutes(slot.end_time) > timeToMinutes(slot.start_time),
  )
  const sessions = slots
    .flatMap((slot) => {
      const rule = {
        active: true,
        weekday: slot.weekday,
        start_time: slot.start_time,
        end_time: slot.end_time,
        effective_from: input.startDate,
        effective_to: null,
      } as ScheduleRule
      return generateRuleDates(rule, from, to).map((date) => ({
        date,
        start: slot.start_time,
        end: slot.end_time,
        minutes: sessionDurationMinutes(slot.start_time, slot.end_time),
      }))
    })
    .filter((session) => sessionEndInstant(session.date, session.end).getTime() > now.getTime())
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))

  if (sessions.length === 0) return empty

  let cumulative = 0
  let sessionCount = 0
  let estimatedEndDate: string | null = null
  for (const session of sessions) {
    sessionCount += 1
    cumulative += session.minutes
    if (cumulative >= purchasedMinutes) {
      estimatedEndDate = session.date
      break
    }
  }
  const first = sessions[0]
  return {
    firstSessionDate: first.date,
    firstSessionStart: first.start,
    firstSessionEnd: first.end,
    estimatedEndDate,
    sessionCount,
    shortfallMinutes: estimatedEndDate ? 0 : Math.max(0, purchasedMinutes - cumulative),
  }
}

/**
 * เป้าหมายการเก็บกวาดครั้งเดียว: คอร์สที่สอนครบแต่ยังไม่เก็บเข้าคลัง และนักเรียนที่ไม่มีคอร์สเรียนเหลือแล้ว
 */
export function findFinishedCleanupTargets(data: AppData): {
  courseIds: string[]
  studentIds: string[]
} {
  const actualByCourse = new Map<string, number>()
  for (const log of data.logs) {
    actualByCourse.set(log.course_id, (actualByCourse.get(log.course_id) ?? 0) + log.actual_minutes)
  }
  const completedCourseIds = new Set(
    data.courses
      .filter(
        (course) =>
          !course.archived_at &&
          !course.paused_at &&
          course.purchased_minutes > 0 &&
          (actualByCourse.get(course.id) ?? 0) >= course.purchased_minutes,
      )
      .map((course) => course.id),
  )

  const coursesByStudent = new Map<string, Course[]>()
  for (const course of data.courses) {
    const list = coursesByStudent.get(course.student_id) ?? []
    list.push(course)
    coursesByStudent.set(course.student_id, list)
  }
  const studentIds = data.students
    .filter((student) => {
      if (student.archived_at || student.paused_at) return false
      const courses = coursesByStudent.get(student.id) ?? []
      return (
        courses.length > 0 &&
        courses.every((course) => Boolean(course.archived_at) || completedCourseIds.has(course.id))
      )
    })
    .map((student) => student.id)

  return { courseIds: [...completedCourseIds], studentIds }
}
