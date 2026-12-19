import { CalEvent, Task } from './types'
import { occurrencesBetween } from './recur'
import { addDays, convertZone, diffDays } from './dates'

export interface CalItem { key: string; kind: 'event' | 'task'; id: string; title: string; date: string; endDate: string; start: string | null; end: string | null; color: string; allDay: boolean; occurrence: string; done?: boolean; priority?: number; location?: string }

/** Expand events (incl. recurring, multi-day, other time zones) and dated tasks into items within [from, to] in the viewer's zone. */
export function calendarItems(events: CalEvent[], tasks: Task[], from: string, to: string, tz: string, q = ''): CalItem[] {
  const out: CalItem[] = []; const ql = q.trim().toLowerCase()
  const match = (s: string) => !ql || s.toLowerCase().includes(ql)
  for (const e of events) {
    if (!match(e.title + ' ' + e.location + ' ' + e.description)) continue
    const span = e.endDate && e.endDate > e.date ? diffDays(e.endDate, e.date) : 0
    for (const occ of occurrencesBetween(e.recurrence, e.date, addDays(from, -span - 1), addDays(to, 1))) {
      if (e.exceptions.includes(occ)) continue
      let date = occ, end = addDays(occ, span), start = e.startTime, fin = e.endTime
      if (!e.allDay && e.startTime && e.tz && e.tz !== tz) {
        const s = convertZone(occ, e.startTime, e.tz, tz); date = s.date; start = s.time
        if (e.endTime) { const f = convertZone(addDays(occ, span), e.endTime, e.tz, tz); end = f.date; fin = f.time } else end = date
      }
      if (end < from || date > to) continue
      out.push({ key: `e:${e.id}:${occ}`, kind: 'event', id: e.id, title: e.title, date, endDate: end, start: e.allDay ? null : start, end: e.allDay ? null : fin, color: e.color, allDay: e.allDay || !start, occurrence: occ, location: e.location })
    }
  }
  for (const t of tasks) {
    if (!t.dueDate || t.archived || t.dueDate < from || t.dueDate > to || !match(t.title)) continue
    out.push({ key: `t:${t.id}`, kind: 'task', id: t.id, title: t.title, date: t.dueDate, endDate: t.dueDate, start: t.dueTime, end: null, color: '', allDay: !t.dueTime, occurrence: t.dueDate, done: t.completed, priority: t.priority })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || Number(!a.allDay) - Number(!b.allDay) || (a.start ?? '').localeCompare(b.start ?? ''))
}
export const coversDay = (i: CalItem, d: string) => i.date <= d && i.endDate >= d
