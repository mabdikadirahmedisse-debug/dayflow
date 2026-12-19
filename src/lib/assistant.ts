import { DataState, Prefs, Task, CalEvent } from './types'
import { addDays, timeToMin, minToTime, diffDays, weekday } from './dates'
import { occurrencesBetween } from './recur'
import { parseQuickAdd, ParseResult } from './nlp'

/**
 * DAYFLOW Assistant — fully rule-based and local. No AI service is called and none is pretended.
 * Every function returns proposals; nothing changes until the user presses an Apply button.
 */
export interface Block { start: string; end: string; title: string; kind: 'event' | 'task' | 'proposed' | 'break'; taskId?: string }
export interface Conflict { date: string; a: string; b: string; time: string }

const active = (d: DataState) => d.tasks.filter(t => !t.completed && !t.archived)

export function workloadSummary(d: DataState, today: string) {
  const a = active(d)
  const overdue = a.filter(t => t.dueDate && t.dueDate < today)
  const dueToday = a.filter(t => t.dueDate === today)
  const week = a.filter(t => t.dueDate && t.dueDate > today && t.dueDate <= addDays(today, 7))
  const noDate = a.filter(t => !t.dueDate)
  const est = (ts: Task[]) => ts.reduce((m, t) => m + (t.durationMin ?? 30), 0)
  const perDay = Array.from({ length: 7 }, (_, i) => { const day = addDays(today, i); return { day, count: a.filter(t => t.dueDate === day).length, minutes: est(a.filter(t => t.dueDate === day)) } })
  const busiest = [...perDay].sort((x, y) => y.minutes - x.minutes)[0]
  return { overdue, dueToday, week, noDate, todayMinutes: est([...overdue, ...dueToday]), perDay, busiest, p1: a.filter(t => t.priority === 1) }
}

/** Transparent scoring: overdue days, closeness of deadline, priority, and age. Returns reasons with each suggestion. */
export function suggestPriorities(d: DataState, today: string) {
  return active(d).filter(t => !t.parentId).map(t => {
    const reasons: string[] = []; let score = 0
    if (t.dueDate) {
      const dd = diffDays(t.dueDate, today)
      if (dd < 0) { score += 40 + Math.min(30, -dd * 3); reasons.push(`overdue by ${-dd} day${dd === -1 ? '' : 's'}`) }
      else if (dd === 0) { score += 35; reasons.push('due today') }
      else if (dd <= 2) { score += 25; reasons.push(`due in ${dd} day${dd === 1 ? '' : 's'}`) }
      else if (dd <= 7) { score += 12; reasons.push('due this week') }
    }
    score += (4 - t.priority) * 10; if (t.priority < 4) reasons.push(`priority P${t.priority}`)
    const age = diffDays(today, t.createdAt.slice(0, 10)); if (age > 14 && !t.dueDate) { score += 8; reasons.push(`waiting ${age} days with no date`) }
    const suggested = (score >= 60 ? 1 : score >= 40 ? 2 : score >= 25 ? 3 : 4) as Task['priority']
    return { task: t, score, reasons, suggested }
  }).sort((a, b) => b.score - a.score)
}

export function approachingDeadlines(d: DataState, today: string, days = 7) {
  const tasks = active(d).filter(t => t.dueDate && t.dueDate >= today && t.dueDate <= addDays(today, days)).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
  const projects = d.projects.filter(p => p.status === 'active' && p.targetDate && p.targetDate >= today && p.targetDate <= addDays(today, days * 2))
  const goals = d.goals.filter(g => g.status === 'active' && g.targetDate && g.targetDate >= today && g.targetDate <= addDays(today, days * 2))
  return { tasks, projects, goals }
}

export function eventsOn(d: DataState, date: string): CalEvent[] {
  return d.events.filter(e => !e.exceptions.includes(date) && occurrencesBetween(e.recurrence, e.date, date, date).length > 0)
}
/** Busy blocks on a date: timed events and timed tasks. */
export function busyBlocks(d: DataState, date: string): Block[] {
  const out: Block[] = []
  for (const e of eventsOn(d, date)) if (!e.allDay && e.startTime) out.push({ start: e.startTime, end: e.endTime ?? minToTime(Math.min(1439, timeToMin(e.startTime) + 60)), title: e.title, kind: 'event' })
  for (const t of active(d)) if (t.dueDate === date && t.dueTime) out.push({ start: t.dueTime, end: minToTime(Math.min(1439, timeToMin(t.dueTime) + (t.durationMin ?? 30))), title: t.title, kind: 'task', taskId: t.id })
  return out.sort((a, b) => a.start.localeCompare(b.start))
}
export function findConflicts(d: DataState, from: string, days: number): Conflict[] {
  const out: Conflict[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i); const b = busyBlocks(d, date)
    for (let x = 0; x < b.length; x++) for (let y = x + 1; y < b.length; y++)
      if (timeToMin(b[y].start) < timeToMin(b[x].end) && timeToMin(b[x].start) < timeToMin(b[y].end)) out.push({ date, a: b[x].title, b: b[y].title, time: b[y].start })
  }
  return out
}

/** Greedy day planner: fills free time inside working hours with untimed tasks, most urgent first, with short breaks. */
export function planDay(d: DataState, prefs: Prefs, date: string, today: string, nowTime: string | null) {
  const workStart = timeToMin(prefs.workStart), workEnd = timeToMin(prefs.workEnd)
  const busy = busyBlocks(d, date)
  const startFloor = date === today && nowTime ? Math.max(workStart, Math.ceil(timeToMin(nowTime) / 15) * 15) : workStart
  const candidates = suggestPriorities(d, today).map(s => s.task).filter(t => !t.dueTime && (t.dueDate === null ? false : t.dueDate <= date))
  const extra = suggestPriorities(d, today).map(s => s.task).filter(t => !t.dueTime && !t.dueDate && t.priority <= 2)
  const queue = [...candidates, ...extra]
  const blocks: Block[] = [...busy]; const proposed: Block[] = []; const unscheduled: Task[] = []
  let cursor = startFloor
  const freeAt = (s: number, len: number) => !blocks.some(b => s < timeToMin(b.end) && timeToMin(b.start) < s + len)
  for (const t of queue) {
    const len = t.durationMin ?? 30; let placed = false
    for (let s = cursor; s + len <= workEnd; s += 15) {
      if (freeAt(s, len)) {
        const blk: Block = { start: minToTime(s), end: minToTime(s + len), title: t.title, kind: 'proposed', taskId: t.id }
        blocks.push(blk); proposed.push(blk); cursor = s + len + (len >= 60 ? 15 : 5); placed = true; break
      }
    }
    if (!placed) unscheduled.push(t)
  }
  const capacity = Math.max(0, workEnd - startFloor) - busy.reduce((m, b) => m + Math.max(0, Math.min(workEnd, timeToMin(b.end)) - Math.max(startFloor, timeToMin(b.start))), 0)
  return { blocks: blocks.sort((a, b) => a.start.localeCompare(b.start)), proposed, unscheduled, capacity, workday: workEnd > workStart && prefs.workDays.includes(weekday(date)) }
}

/** Suggest realistic dates for undated tasks by spreading them over the next working days with a daily minute budget. */
export function suggestSchedule(d: DataState, prefs: Prefs, today: string, budgetMin = 180) {
  const undated = active(d).filter(t => !t.dueDate && !t.parentId).sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt)).slice(0, 30)
  const load = new Map<string, number>()
  for (const t of active(d)) if (t.dueDate && t.dueDate >= today) load.set(t.dueDate, (load.get(t.dueDate) ?? 0) + (t.durationMin ?? 30))
  const out: { task: Task; date: string }[] = []
  for (const t of undated) {
    for (let i = 0; i < 60; i++) {
      const day = addDays(today, i); if (!prefs.workDays.includes(weekday(day))) continue
      const used = load.get(day) ?? 0, len = t.durationMin ?? 30
      if (used + len <= budgetMin) { load.set(day, used + len); out.push({ task: t, date: day }); break }
    }
  }
  return out
}

/** Break a large goal or project into steps using keyword templates (clearly labelled as templates, not AI). */
const TEMPLATES: [RegExp, string[]][] = [
  [/exam|study|test|learn|course|revise/i, ['List the topics to cover', 'Gather notes and materials', 'Make a study timetable', 'Study topic block 1', 'Study topic block 2', 'Do practice questions', 'Review weak areas', 'Final revision']],
  [/launch|release|ship|product|app|website/i, ['Define scope and success criteria', 'List requirements', 'Design', 'Build the first version', 'Test and fix issues', 'Prepare launch announcement', 'Launch', 'Collect feedback']],
  [/trip|travel|vacation|holiday/i, ['Choose dates and budget', 'Book transport', 'Book accommodation', 'Plan the itinerary', 'Check documents (passport, visas)', 'Pack', 'Arrange home and pets']],
  [/move|moving|relocat/i, ['Set a moving date', 'Declutter', 'Get packing supplies', 'Book movers or a van', 'Update address with services', 'Pack room by room', 'Clean the old place']],
  [/write|essay|report|thesis|article|book|paper/i, ['Clarify the question / audience', 'Research and collect sources', 'Outline', 'Write the first draft', 'Revise structure', 'Edit and proofread', 'Submit / publish']],
  [/event|party|wedding|birthday|conference/i, ['Set date and budget', 'Draft the guest list', 'Book the venue', 'Send invitations', 'Arrange food and drinks', 'Plan the schedule', 'Confirm suppliers the week before']],
  [/clean|organi[sz]e|declutter|tidy/i, ['Pick the area to start with', 'Sort items: keep / donate / discard', 'Clean surfaces', 'Organise what remains', 'Take donations away']],
  [/job|apply|interview|career/i, ['Update CV', 'List target roles and companies', 'Tailor applications', 'Send applications', 'Prepare for interviews', 'Follow up']],
]
export function breakDown(goal: string): { steps: string[]; template: string } {
  for (const [re, steps] of TEMPLATES) if (re.test(goal)) return { steps, template: re.source.split('|')[0].replace(/[^a-z]/gi, '') }
  return { steps: ['Define what “done” looks like', 'List everything that needs to happen', 'Do the first small step', 'Work through the main tasks', 'Review the result', 'Wrap up and follow up'], template: 'general' }
}

/** Multi-line natural-language capture: one task per non-empty line (bullets/numbers stripped). */
export function parseMany(text: string, ctx: Parameters<typeof parseQuickAdd>[1]): ParseResult[] {
  return text.split(/\n|;/).map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).map(l => parseQuickAdd(l, ctx))
}

export type Intent = 'plan' | 'summary' | 'priorities' | 'deadlines' | 'conflicts' | 'breakdown' | 'schedule' | 'create' | 'help'
export function detectIntent(text: string): Intent {
  const t = text.toLowerCase()
  if (/^(add|create|remind me|new task)\b/.test(t)) return 'create'
  if (/plan|schedule my (day|today)|time ?block/.test(t)) return 'plan'
  if (/break|split|steps|smaller/.test(t)) return 'breakdown'
  if (/conflict|overlap|clash|double.?book/.test(t)) return 'conflicts'
  if (/priorit|what should i|focus|important/.test(t)) return 'priorities'
  if (/deadline|due soon|approaching|coming up/.test(t)) return 'deadlines'
  if (/summar|workload|how busy|overview/.test(t)) return 'summary'
  if (/spread|undated|no date|when should|suggest (dates|a schedule)|realistic/.test(t)) return 'schedule'
  if (t.length > 3 && /\b(tomorrow|today|every|at \d|next|p[1-4]|#|@)\b/.test(t)) return 'create'
  return 'help'
}
