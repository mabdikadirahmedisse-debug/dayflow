import { useMemo } from 'react'
import { useStore, usePrefs } from './store'
import { Task, Habit, HabitLog, Goal, Project, Prefs } from './types'
import { addDays, todayIn, weekday, startOfWeek, diffDays } from './dates'
import { useEffect, useState } from 'react'

/** Re-renders at midnight (user time zone) so Today/Overdue stay correct in long-lived tabs. */
export function useToday(): string {
  const tz = usePrefs().timezone
  const [d, setD] = useState(() => todayIn(tz))
  useEffect(() => { setD(todayIn(tz)); const iv = setInterval(() => setD(todayIn(tz)), 30000); return () => clearInterval(iv) }, [tz])
  return d
}
export type SortMode = 'manual' | 'date' | 'priority' | 'name' | 'created'
export function sortTasks(ts: Task[], mode: SortMode): Task[] {
  const a = [...ts]
  const dateKey = (t: Task) => (t.dueDate ?? '9999-99-99') + (t.dueTime ?? '99:99')
  if (mode === 'manual') a.sort((x, y) => x.order - y.order)
  if (mode === 'date') a.sort((x, y) => dateKey(x).localeCompare(dateKey(y)) || x.priority - y.priority)
  if (mode === 'priority') a.sort((x, y) => x.priority - y.priority || dateKey(x).localeCompare(dateKey(y)))
  if (mode === 'name') a.sort((x, y) => x.title.localeCompare(y.title))
  if (mode === 'created') a.sort((x, y) => y.createdAt.localeCompare(x.createdAt))
  return a
}
export const activeTasks = (ts: Task[]) => ts.filter(t => !t.completed && !t.archived)
export function projectProgress(p: Project, ts: Task[]) {
  const mine = ts.filter(t => t.projectId === p.id && !t.archived)
  const done = mine.filter(t => t.completed).length
  return { total: mine.length, done, pct: mine.length ? Math.round((done / mine.length) * 100) : 0 }
}
export function useLookups() {
  const projects = useStore(s => s.data.projects), labels = useStore(s => s.data.labels), sections = useStore(s => s.data.sections)
  return useMemo(() => ({
    project: new Map(projects.map(p => [p.id, p])), label: new Map(labels.map(l => [l.id, l])), section: new Map(sections.map(s => [s.id, s])),
    projectName: (id: string | null) => id ? projects.find(p => p.id === id)?.name ?? 'Unknown' : 'Inbox',
    labelName: (id: string) => labels.find(l => l.id === id)?.name ?? '',
  }), [projects, labels, sections])
}

// ---------- habits ----------
export function isScheduled(h: Habit, date: string): boolean {
  if (date < h.startDate) return false
  const wd = weekday(date)
  switch (h.schedule.type) {
    case 'daily': return true
    case 'weekdays': return wd >= 1 && wd <= 5
    case 'custom': return h.schedule.days.includes(wd)
    case 'weekly': return true // any day counts toward the weekly target
  }
}
export function habitStats(h: Habit, logs: HabitLog[], today: string, weekStart: number) {
  const done = new Set(logs.filter(l => l.habitId === h.id).map(l => l.date))
  if (h.schedule.type === 'weekly') {
    const target = Math.max(1, h.schedule.timesPerWeek)
    const weekCount = (ws: string) => { let n = 0; for (let i = 0; i < 7; i++) if (done.has(addDays(ws, i))) n++; return n }
    let ws = startOfWeek(today, weekStart), streak = 0
    if (weekCount(ws) >= target) streak++
    ws = addDays(ws, -7)
    while (ws >= startOfWeek(h.startDate, weekStart) && weekCount(ws) >= target && streak < 1000) { streak++; ws = addDays(ws, -7) }
    let best = 0, run = 0
    for (let w = startOfWeek(h.startDate, weekStart); w <= today; w = addDays(w, 7)) { if (weekCount(w) >= target) { run++; best = Math.max(best, run) } else if (w < startOfWeek(today, weekStart)) run = 0 }
    const thisWeek = weekCount(startOfWeek(today, weekStart))
    const last30 = rate30(h, done, today)
    return { streak, best, unit: 'week' as const, thisWeek, target, rate: last30, total: done.size, doneToday: done.has(today) }
  }
  let streak = 0, d = today
  if (!done.has(d)) d = addDays(d, -1) // today not done yet doesn't break the streak
  for (let i = 0; i < 3650 && d >= h.startDate; i++, d = addDays(d, -1)) {
    if (!isScheduled(h, d)) continue
    if (done.has(d)) streak++; else break
  }
  let best = 0, run = 0
  for (let x = h.startDate; x <= today && diffDays(today, x) < 3700; x = addDays(x, 1)) {
    if (!isScheduled(h, x)) continue
    if (done.has(x)) { run++; best = Math.max(best, run) } else if (x !== today) run = 0
  }
  return { streak, best: Math.max(best, streak), unit: 'day' as const, thisWeek: 0, target: 1, rate: rate30(h, done, today), total: done.size, doneToday: done.has(today) }
}
function rate30(h: Habit, done: Set<string>, today: string) {
  let sch = 0, hit = 0
  for (let i = 0; i < 30; i++) {
    const d = addDays(today, -i); if (d < h.startDate) break
    if (h.schedule.type === 'weekly') { sch += h.schedule.timesPerWeek / 7; if (done.has(d)) hit++ }
    else if (isScheduled(h, d)) { sch++; if (done.has(d)) hit++ }
  }
  return sch ? Math.min(100, Math.round((hit / sch) * 100)) : 0
}

// ---------- goals ----------
export function goalProgress(g: Goal, projects: Project[], tasks: Task[]): { pct: number; basis: string } {
  if (g.milestones.length) { const d = g.milestones.filter(m => m.done).length; return { pct: Math.round((d / g.milestones.length) * 100), basis: `${d}/${g.milestones.length} milestones` } }
  const ps = projects.filter(p => g.projectIds.includes(p.id))
  if (ps.length) {
    const tot = ps.map(p => projectProgress(p, tasks)); const all = tot.reduce((a, b) => a + b.total, 0), done = tot.reduce((a, b) => a + b.done, 0)
    return { pct: all ? Math.round((done / all) * 100) : 0, basis: `${done}/${all} project tasks` }
  }
  if (g.status === 'achieved') return { pct: 100, basis: 'Achieved' }
  return { pct: g.manualProgress, basis: 'Manual' }
}
export const weekStartOf = (p: Prefs) => p.weekStart
