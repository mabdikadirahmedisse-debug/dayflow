import { Recurrence } from './types'
import { addDays, addMonths, addYears, diffDays, startOfWeek, weekday, WD_SHORT, WD_LONG, parseYMD } from './dates'

const MAX_STEPS = 4000
const ord = (n: number) => n === -1 ? 'last day' : n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)])

/** Next occurrence strictly after `from` following the rule's fixed schedule (null when the series has ended). */
export function stepOnce(r: Recurrence, from: string, anchor?: string): string | null {
  let next: string
  switch (r.freq) {
    case 'day': next = addDays(from, r.interval); break
    case 'week': {
      if (r.byWeekday && r.byWeekday.length) {
        const base = startOfWeek(anchor ?? from, 1); let c = addDays(from, 1), found: string | null = null
        for (let i = 0; i < 7 * Math.max(1, r.interval) * 2 + 7 && !found; i++, c = addDays(c, 1)) {
          if (!r.byWeekday.includes(weekday(c))) continue
          const wk = Math.floor(diffDays(startOfWeek(c, 1), base) / 7)
          if (((wk % r.interval) + r.interval) % r.interval === 0) found = c
        }
        next = found ?? addDays(from, 7 * r.interval)
      } else next = addDays(from, 7 * r.interval)
      break
    }
    case 'month': next = addMonths(from, r.interval, r.monthDay ?? parseYMD(anchor ?? from)[2]); break
    case 'year': next = addYears(from, r.interval); break
  }
  if (r.until && next > r.until) return null
  return next
}

/**
 * Next due date after completing a recurring task.
 * Fixed schedule: first occurrence after max(due, today) so completing late/early never produces a past date or skips the series.
 * After-completion ("every!"): counted from today.
 */
export function nextDue(r: Recurrence, due: string | null, today: string): string | null {
  const anchor = due ?? today
  if (r.afterCompletion) {
    const a = r.freq === 'week' && r.byWeekday?.length ? today : today
    return stepOnce(r, a, a)
  }
  let cur = due ?? today
  const floor = cur > today ? cur : today
  let n = 0
  // advance along the fixed schedule until strictly after the floor
  let nx = stepOnce(r, cur, anchor)
  while (nx && nx <= floor && n++ < MAX_STEPS) { cur = nx; nx = stepOnce(r, cur, anchor) }
  return nx
}

/** All occurrences within [from,to] for a recurring series starting at `start` (used by the calendar). */
export function occurrencesBetween(r: Recurrence | null, start: string, from: string, to: string): string[] {
  if (!r) return start >= from && start <= to ? [start] : []
  const out: string[] = []; let cur = start, n = 0
  if (cur >= from && cur <= to) out.push(cur)
  // fast-forward for day/week-interval series to avoid long loops
  if (r.freq === 'day' && cur < from) { const k = Math.floor(diffDays(from, cur) / r.interval) - 1; if (k > 0) cur = addDays(cur, k * r.interval) }
  while (n++ < MAX_STEPS) {
    const nx = stepOnce(r, cur, start); if (!nx || nx > to) break
    cur = nx; if (cur >= from) out.push(cur)
  }
  return out
}

export function describeRecurrence(r: Recurrence | null | undefined): string {
  if (!r) return 'Does not repeat'
  const pre = r.afterCompletion ? 'Every ' : 'Every '
  const suffix = (r.afterCompletion ? ' after completion' : '') + (r.until ? ` until ${r.until}` : '')
  const n = r.interval
  let core: string
  if (r.freq === 'day') core = n === 1 ? 'day' : n === 2 ? 'other day' : `${n} days`
  else if (r.freq === 'week') {
    const days = [...(r.byWeekday ?? [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    const key = days.join()
    if (key === '1,2,3,4,5' && n === 1) core = 'weekday'
    else if (key === '6,0' && n === 1) core = 'weekend'
    else if (days.length) core = (n > 1 ? `${n} weeks on ` : '') + days.map(d => n > 1 ? WD_SHORT[d] : WD_LONG[d]).join(', ')
    else core = n === 1 ? 'week' : n === 2 ? 'other week' : `${n} weeks`
  } else if (r.freq === 'month') core = (n === 1 ? 'month' : n === 2 ? 'other month' : `${n} months`) + (r.monthDay ? ` on the ${ord(r.monthDay)}` : '')
  else core = n === 1 ? 'year' : `${n} years`
  return pre + core + suffix
}
