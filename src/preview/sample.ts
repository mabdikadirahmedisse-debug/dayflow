/**
 * PREVIEW BUILDS ONLY (VITE_PREVIEW=true). Adds clearly labelled sample records to the signed-in
 * device-only account so every page has something to explore. Never part of the public build.
 *
 * Everything is added in ONE undoable action ("Sample data added"), through the same data layer as
 * the rest of the app. Ids are derived from the account, so pressing the button twice adds nothing
 * the second time. All names are generic; amounts are round example figures, not anyone's finances.
 */
import { tx, getState } from '../lib/store'
import { newTaskDefaults, newProjectDefaults, stableId, PROJECT_COLORS } from '../lib/actions'
import { addDays, todayIn, monthKey } from '../lib/dates'
import type { Priority } from '../lib/types'

const SAMPLE_NOTE = 'Sample data (preview). Safe to edit or delete.'

export function hasSampleData(): boolean {
  const s = getState()
  return !!s.userId && s.data.projects.some(p => p.id === sid('project:home'))
}
const sid = (k: string) => stableId(`${getState().userId}:sample:${k}`)

export function addSampleData(): number {
  if (!getState().userId || hasSampleData()) return 0
  const prefs = getState().prefs
  const today = todayIn(prefs.timezone)
  const d = (n: number) => addDays(today, n)
  const cur = prefs.baseCurrency || 'USD'
  let n = 0
  tx('Sample data added', t => {
    const ins: typeof t.insert = (col, item) => { n++; return t.insert(col, item) }

    // Labels
    const lbl = {
      quick: ins('labels', { id: sid('label:quick'), name: 'quick-win', color: PROJECT_COLORS[6] }).id,
      errand: ins('labels', { id: sid('label:errand'), name: 'errand', color: PROJECT_COLORS[3] }).id,
      deep: ins('labels', { id: sid('label:deep'), name: 'deep-work', color: PROJECT_COLORS[4] }).id,
    }

    // Projects and sections
    const base = getState().data.projects.length
    const home = ins('projects', { ...newProjectDefaults({ order: base + 1, name: 'Home refresh', description: SAMPLE_NOTE, color: PROJECT_COLORS[2], favorite: true, targetDate: d(30) }), id: sid('project:home') }).id
    const work = ins('projects', { ...newProjectDefaults({ order: base + 2, name: 'Website launch', description: SAMPLE_NOTE, color: PROJECT_COLORS[4], targetDate: d(14) }), id: sid('project:work') }).id
    const learn = ins('projects', { ...newProjectDefaults({ order: base + 3, name: 'Learn Spanish', description: SAMPLE_NOTE, color: PROJECT_COLORS[5] }), id: sid('project:learn') }).id
    const sec = {
      plan: ins('sections', { id: sid('sec:plan'), projectId: work, name: 'Planning', order: 1 }).id,
      build: ins('sections', { id: sid('sec:build'), projectId: work, name: 'Build', order: 2 }).id,
      ship: ins('sections', { id: sid('sec:ship'), projectId: work, name: 'Launch', order: 3 }).id,
    }

    // Tasks: today, overdue, upcoming, someday, subtasks, a recurring one, a completed one
    let order = 0
    const task = (k: string, title: string, o: { due?: number | null; time?: string; p?: Priority; project?: string | null; section?: string | null; parent?: string | null; labels?: string[]; done?: number; every?: 'day' | 'week'; desc?: string } = {}) => {
      const done = o.done !== undefined
      const rec = ins('tasks', {
        ...newTaskDefaults({
          title, description: o.desc ?? '', dueDate: o.due === undefined || o.due === null ? null : d(o.due), dueTime: o.time ?? null,
          priority: o.p ?? 4, projectId: o.project ?? null, sectionId: o.section ?? null, parentId: o.parent ?? null,
          labelIds: o.labels ?? [], recurrence: o.every ? { freq: o.every, interval: 1 } : null,
          completed: done, completedAt: done ? `${d(o.done!)}T17:00:00.000Z` : null, completedCount: done ? 1 : 0, order: ++order,
        }), id: sid('task:' + k),
      })
      if (done) ins('completions', { id: sid('done:' + k), taskId: rec.id, title, projectId: rec.projectId, priority: rec.priority, at: `${d(o.done!)}T17:00:00.000Z`, date: d(o.done!) })
      return rec.id
    }
    task('inbox1', 'Reply to the plumber about Thursday', { due: 0, time: '10:00', p: 2, labels: [lbl.quick] })
    task('inbox2', 'Pick up dry cleaning', { due: 0, labels: [lbl.errand] })
    task('inbox3', 'Renew library card', { due: -2, p: 3, labels: [lbl.errand] })
    task('inbox4', 'Sort out photos from the weekend', {})
    task('water', 'Water the plants', { due: 0, every: 'day', labels: [lbl.quick] })
    task('review', 'Weekly review', { due: 3, time: '18:00', every: 'week', p: 2 })
    const paint = task('paint', 'Repaint the hallway', { due: 5, project: home, p: 2, desc: 'Light grey, two coats.' })
    task('paint1', 'Buy paint and rollers', { due: 1, project: home, parent: paint, labels: [lbl.errand] })
    task('paint2', 'Move the shoe rack out', { due: 4, project: home, parent: paint })
    task('paint3', 'Tape the skirting boards', { project: home, parent: paint, done: -1 })
    task('shelf', 'Fix the wobbly shelf', { due: -1, project: home, p: 1, labels: [lbl.quick] })
    task('lamp', 'Choose a new reading lamp', { due: 12, project: home })
    task('brief', 'Write the launch brief', { project: work, section: sec.plan, done: -3 })
    task('sitemap', 'Agree the sitemap', { project: work, section: sec.plan, done: -2, p: 2 })
    task('home', 'Design the home page', { due: 0, time: '14:00', project: work, section: sec.build, p: 1, labels: [lbl.deep] })
    task('copy', 'Write copy for the About page', { due: 2, project: work, section: sec.build, labels: [lbl.deep] })
    task('forms', 'Test the contact form on a phone', { due: 6, project: work, section: sec.build, p: 3 })
    task('dns', 'Point the domain at the new site', { due: 13, project: work, section: sec.ship, p: 2 })
    task('announce', 'Announce the launch', { due: 14, project: work, section: sec.ship })
    task('lesson', 'Spanish lesson: past tense', { due: 0, time: '19:30', project: learn, every: 'week' })
    task('vocab', 'Practise 20 new words', { due: 1, project: learn, labels: [lbl.quick] })
    task('podcast', 'Listen to one podcast episode', { project: learn, done: 0 })
    task('film', 'Watch a film with Spanish subtitles', { due: 9, project: learn })

    // Calendar events
    ins('events', { id: sid('ev:standup'), title: 'Team check-in', description: '', location: 'Video call', date: d(0), endDate: null, startTime: '09:30', endTime: '10:00', allDay: false, color: PROJECT_COLORS[4], tz: prefs.timezone, recurrence: { freq: 'week', interval: 1, byWeekday: [1, 3, 5] }, reminders: [], exceptions: [] })
    ins('events', { id: sid('ev:dentist'), title: 'Dentist', description: SAMPLE_NOTE, location: 'Clinic', date: d(2), endDate: null, startTime: '11:00', endTime: '11:45', allDay: false, color: PROJECT_COLORS[6], tz: prefs.timezone, recurrence: null, reminders: [], exceptions: [] })
    ins('events', { id: sid('ev:dinner'), title: 'Dinner with friends', description: '', location: '', date: d(4), endDate: null, startTime: '19:00', endTime: '21:30', allDay: false, color: PROJECT_COLORS[2], tz: prefs.timezone, recurrence: null, reminders: [], exceptions: [] })
    ins('events', { id: sid('ev:trip'), title: 'Weekend away', description: '', location: '', date: d(10), endDate: d(12), startTime: null, endTime: null, allDay: true, color: PROJECT_COLORS[3], tz: prefs.timezone, recurrence: null, reminders: [], exceptions: [] })

    // Habits with check-ins over the last two weeks
    const habit = (k: string, name: string, color: string, schedule: { type: 'daily' | 'weekdays' | 'custom' | 'weekly'; days: number[]; timesPerWeek: number }, misses: number[]) => {
      const h = ins('habits', { id: sid('habit:' + k), name, description: '', color, schedule, reminderTime: null, startDate: d(-20), paused: false, archived: false })
      for (let i = 1; i <= 14; i++) if (!misses.includes(i)) ins('habitLogs', { id: stableId(h.id + ':' + d(-i)), habitId: h.id, date: d(-i) })
    }
    habit('walk', 'Walk 30 minutes', PROJECT_COLORS[3], { type: 'daily', days: [], timesPerWeek: 7 }, [3, 8, 9])
    habit('read', 'Read 10 pages', PROJECT_COLORS[2], { type: 'daily', days: [], timesPerWeek: 7 }, [2, 5, 6, 11])
    habit('water', 'Drink water', PROJECT_COLORS[4], { type: 'daily', days: [], timesPerWeek: 7 }, [])
    habit('gym', 'Strength training', PROJECT_COLORS[6], { type: 'weekly', days: [], timesPerWeek: 3 }, [1, 2, 4, 5, 7, 8, 10, 11, 13])

    // Notes
    const folder = ins('noteFolders', { id: sid('nf:ideas'), name: 'Ideas' }).id
    ins('notes', { id: sid('note:welcome'), title: 'About this sample data', html: `<p>${SAMPLE_NOTE}</p><p>Everything here was added by the preview's <b>Add sample data</b> button. Use <b>Undo</b>, or delete items one by one.</p>`, folderId: null, tags: ['sample'], pinned: true, archived: false, projectId: null, goalId: null })
    ins('notes', { id: sid('note:launch'), title: 'Launch checklist', html: '<ul><li>Check every page on a phone</li><li>Spell-check the copy</li><li>Test the contact form</li></ul>', folderId: folder, tags: ['work'], pinned: false, archived: false, projectId: work, goalId: null })
    ins('notes', { id: sid('note:spanish'), title: 'Spanish phrases', html: '<p>¿Qué tal? · Hasta luego · Me gustaría…</p>', folderId: folder, tags: ['learning'], pinned: false, archived: false, projectId: learn, goalId: null })

    // Goals
    ins('goals', { id: sid('goal:spanish'), title: 'Hold a 10-minute conversation in Spanish', description: SAMPLE_NOTE, period: 'long', targetDate: d(90), status: 'active', milestones: [{ id: sid('ms:1'), title: 'Finish beginner course', done: true }, { id: sid('ms:2'), title: 'Learn 500 words', done: false }, { id: sid('ms:3'), title: 'First practice call', done: false }], projectIds: [learn], manualProgress: 0 })
    ins('goals', { id: sid('goal:site'), title: 'Launch the new website', description: SAMPLE_NOTE, period: 'monthly', targetDate: d(14), status: 'active', milestones: [], projectIds: [work], manualProgress: 0 })

    // Finance: round example figures, clearly sample
    const month = monthKey(today)
    const tr = (k: string, type: 'income' | 'expense', amount: number, category: string, day: number, note: string) =>
      ins('transactions', { id: sid('tx:' + k), type, amount, currency: cur, category, date: d(day), note: `${note} (sample)` })
    tr('salary', 'income', 3000, 'Salary', -10, 'Monthly pay')
    tr('rent', 'expense', 1000, 'Housing', -9, 'Rent')
    tr('food1', 'expense', 80, 'Food', -6, 'Groceries')
    tr('food2', 'expense', 45, 'Food', -2, 'Groceries')
    tr('bus', 'expense', 30, 'Transport', -5, 'Bus pass top-up')
    tr('power', 'expense', 60, 'Utilities', -4, 'Electricity')
    tr('cinema', 'expense', 20, 'Entertainment', -1, 'Cinema')
    tr('paint', 'expense', 50, 'Shopping', 0, 'Paint and rollers')
    for (const [c, a] of [['Food', 400], ['Transport', 100], ['Entertainment', 80], ['Shopping', 150]] as const)
      ins('budgets', { id: sid('budget:' + c + ':' + month), category: c, amount: a, currency: cur, month })
    ins('savingsGoals', { id: sid('save:trip'), name: 'Summer trip', target: 1200, saved: 450, currency: cur, targetDate: d(120) })
    ins('savingsGoals', { id: sid('save:fund'), name: 'Rainy-day fund', target: 2000, saved: 1300, currency: cur, targetDate: null })

    // A saved filter
    ins('filters', { id: sid('filter:p1'), name: 'Urgent this week', query: 'p1 & next 7 days', color: PROJECT_COLORS[6], order: 1 })
  })
  return n
}
