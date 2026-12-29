import { sessionDurationMinutes, sessionEndInstant } from './date'
import { attachmentSessionId } from './attachments'
import type { Attachment, Course, LessonLog, Session, Student } from './types'

export function isSessionOnCalendar(course: Course, student: Student): boolean {
  return !course.archived_at && !student.archived_at
}

export function findStalePreStartSessionIds(
  courses: Course[],
  sessions: Session[],
  logs: LessonLog[],
  attachments: Attachment[] = [],
): string[] {
  const courseById = new Map(courses.map(course => [course.id, course]))
  const taught = new Set(logs.map(log => log.session_id))
  const noted = new Set(attachments.map(attachmentSessionId).filter((id): id is string => Boolean(id)))
  return sessions
    .filter(session => {
      const course = courseById.get(session.course_id)
      if (!course || session.session_date >= course.start_date) return false
      if (session.kind !== 'regular' || session.status !== 'scheduled') return false
      return !taught.has(session.id) && !noted.has(session.id) && !(session.note ?? '').trim()
    })
    .map(session => session.id)
}

// Keep recorded history; allocate only the outstanding hours to upcoming appointments.
// Re-evaluated after every refresh, including moves, cancellations and edited logs.
export function selectCourseSessions<T extends Session>(course: Course, sessions: T[], logs: LessonLog[], now = new Date()): T[] {
  const courseLogs = logs.filter(log => log.course_id === course.id)
  const logged = new Set(courseLogs.map(log => log.session_id))
  const remainingAfterLogs = Math.max(0, course.purchased_minutes - courseLogs.reduce((sum, log) => sum + log.actual_minutes, 0))
  const fullyTaught = remainingAfterLogs <= 0
  let remaining = remainingAfterLogs
  const selected = new Set<string>()
  const ordered = sessions.filter(session => session.course_id === course.id).sort((a, b) =>
    a.session_date.localeCompare(b.session_date) || a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id))
  const archived = Boolean(course.archived_at)
  // A moved/extra appointment is an explicit commitment. Reserve its hours first
  // so moving a lesson beyond the original end extends that end instead of hiding it.
  if (!archived && remaining > 0) {
    for (const session of ordered) {
      if (logged.has(session.id) || session.status === 'canceled') continue
      if (sessionEndInstant(session.session_date, session.end_time).getTime() <= now.getTime()) continue
      if (session.status !== 'moved' && session.kind !== 'extra') continue
      selected.add(session.id)
      remaining -= sessionDurationMinutes(session.start_time, session.end_time)
    }
  }
  for (const session of ordered) {
    if (selected.has(session.id)) continue
    const past = sessionEndInstant(session.session_date, session.end_time).getTime() <= now.getTime()
    if (logged.has(session.id)) {
      selected.add(session.id)
      continue
    }
    if (session.session_date < course.start_date && session.kind === 'regular' && session.status !== 'moved') continue
    if (past) {
      // Once the purchased hours are used up, old appointments stop resurfacing as teachable lessons.
      if (!archived && !fullyTaught) selected.add(session.id)
      continue
    }
    if (archived) continue
    if (session.status === 'canceled') {
      if (remaining > 0) selected.add(session.id)
      continue
    }
    if (remaining <= 0) continue
    selected.add(session.id)
    remaining -= sessionDurationMinutes(session.start_time, session.end_time)
  }
  return sessions.filter(session => selected.has(session.id))
}
