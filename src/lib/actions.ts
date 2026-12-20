import { tx, getState, Tx } from './store'
import { Task, Project, Priority, CalEvent, Habit, Note, Goal, Transaction, Budget, SavingsGoal, Section, Label, SavedFilter, Category, AppNotification, Folder, NoteFolder } from './types'
import { nextDue } from './recur'
import { todayIn } from './dates'
import { nowISO, uid } from './util'
import { ParseResult } from './nlp'

const today = () => todayIn(getState().prefs.timezone)
const tasks = () => getState().data.tasks

export const PROJECT_COLORS = ['#e7e5e4', '#a8a29e', '#d4b483', '#9fb8a0', '#8fb3d9', '#c9a0c9', '#e0a19b', '#c6c08a', '#7dd3c0', '#f0b37e']
export const LABEL_COLORS = PROJECT_COLORS

export function newTaskDefaults(p: Partial<Task> = {}): Omit<Task, 'id' | 'createdAt' | 'updatedAt'> {
  return { title: '', description: '', dueDate: null, dueTime: null, durationMin: null, priority: 4, projectId: null, sectionId: null, parentId: null, labelIds: [], recurrence: null, reminders: [], comments: [], links: [], completed: false, completedAt: null, completedCount: 0, archived: false, order: 0, noteId: null, ...p }
}
const siblings = (t: Pick<Task, 'projectId' | 'sectionId' | 'parentId'>, excludeId?: string, all = tasks()) =>
  all.filter(x => x.id !== excludeId && x.projectId === t.projectId && (t.parentId ? x.parentId === t.parentId : (!x.parentId && x.sectionId === t.sectionId))).sort((a, b) => a.order - b.order)
const nextOrder = (t: Pick<Task, 'projectId' | 'sectionId' | 'parentId'>, all = tasks()) => { const s = siblings(t, undefined, all); return s.length ? s[s.length - 1].order + 1 : 1 }
export const descendants = (id: string, all = tasks()): Task[] => { const kids = all.filter(t => t.parentId === id); return kids.flatMap(k => [k, ...descendants(k.id, all)]) }

export function createTask(p: Partial<Task>, t?: Tx): Task {
  const run = (x: Tx) => x.insert('tasks', newTaskDefaults({ ...p, order: p.order ?? nextOrder({ projectId: p.projectId ?? null, sectionId: p.sectionId ?? null, parentId: p.parentId ?? null }) }))
  return t ? run(t) : tx('Task added', run)
}

/** Commits a parsed Quick Add, creating any new project/labels in the same undoable step. */
let lastQuick = { key: '', at: 0 }
export function commitQuickAdd(r: ParseResult, extra: Partial<Task> = {}): Task | null {
  const key = JSON.stringify([r.title, r.dueDate, r.dueTime, r.projectName, extra.projectId])
  if (key === lastQuick.key && Date.now() - lastQuick.at < 1500) return null // double-submit guard
  lastQuick = { key, at: Date.now() }
  return tx('Task added', t => {
    let projectId = extra.projectId !== undefined ? extra.projectId : r.projectId
    if (!projectId && r.projectName && !r.projectId) projectId = t.insert('projects', newProjectDefaults({ name: r.projectName })).id
    const labelIds = [...(extra.labelIds ?? []), ...r.labelIds]
    for (const n of r.newLabels) {
      const ex = getState().data.labels.find(l => l.name.toLowerCase() === n.toLowerCase())
      labelIds.push(ex ? ex.id : t.insert('labels', { name: n, color: LABEL_COLORS[getState().data.labels.length % LABEL_COLORS.length] }).id)
    }
    const reminders = getState().prefs.notify.tasks && r.dueTime ? [{ id: uid(), minutesBefore: 0 }] : []
    return createTask({ ...extra, title: r.title, dueDate: r.dueDate ?? extra.dueDate ?? null, dueTime: r.dueTime, durationMin: r.durationMin, priority: (r.priority ?? extra.priority ?? 4) as Priority, projectId: projectId ?? null, sectionId: projectId === (extra.projectId ?? null) ? extra.sectionId ?? null : null, labelIds: [...new Set(labelIds)], recurrence: r.recurrence, reminders }, t)
  })
}

export const updateTask = (id: string, patch: Partial<Task>, label = 'Task updated') => tx(label, t => {
  const cur = t.get('tasks', id); if (!cur) return
  if (patch.projectId !== undefined && patch.projectId !== cur.projectId) {
    // moving across projects: carry subtasks, drop the old section
    if (patch.sectionId === undefined) patch.sectionId = null
    for (const d of descendants(id)) t.update('tasks', d.id, { projectId: patch.projectId, sectionId: patch.sectionId ?? null })
    if (cur.parentId && patch.parentId === undefined) patch.parentId = null
  }
  if (patch.recurrence && cur.recurrence === null && !patch.dueDate && !cur.dueDate) patch.dueDate = today()
  t.update('tasks', id, patch)
})

/** Complete / reopen. Recurring tasks log the completion and roll forward to the next date (the schedule is never deleted). */
export function toggleComplete(id: string): 'completed' | 'reopened' | 'rescheduled' | null {
  const task = tasks().find(t => t.id === id); if (!task) return null
  const td = today()
  return tx(task.completed ? 'Task reopened' : 'Task completed', t => {
    if (task.completed) {
      t.update('tasks', id, { completed: false, completedAt: null })
      const last = getState().data.completions.filter(c => c.taskId === id).sort((a, b) => b.at.localeCompare(a.at))[0]
      if (last) t.remove('completions', last.id)
      if (task.parentId) { const p = t.get('tasks', task.parentId); if (p?.completed) t.update('tasks', p.id, { completed: false, completedAt: null }) }
      return 'reopened'
    }
    t.insert('completions', { taskId: id, title: task.title, projectId: task.projectId, priority: task.priority, at: nowISO(), date: td })
    if (task.recurrence) {
      const nd = nextDue(task.recurrence, task.dueDate, td)
      if (nd) {
        t.update('tasks', id, { dueDate: nd, completedCount: task.completedCount + 1 })
        for (const d of descendants(id)) if (d.completed) t.update('tasks', d.id, { completed: false, completedAt: null })
        return 'rescheduled'
      }
    }
    t.update('tasks', id, { completed: true, completedAt: nowISO(), completedCount: task.completedCount + 1 })
    for (const d of descendants(id)) if (!d.completed) t.update('tasks', d.id, { completed: true, completedAt: nowISO() })
    return 'completed'
  })
}
export const deleteTask = (id: string) => tx('Task deleted', t => { for (const d of descendants(id)) t.remove('tasks', d.id); t.remove('tasks', id) })
export const archiveTask = (id: string, archived = true) => tx(archived ? 'Task archived' : 'Task restored', t => { t.update('tasks', id, { archived }); for (const d of descendants(id)) t.update('tasks', d.id, { archived }) })
export function duplicateTask(id: string) {
  return tx('Task duplicated', t => {
    const copy = (src: Task, parentId: string | null, order: number): Task => {
      const n = t.insert('tasks', { ...newTaskDefaults(src), id: uid(), title: src.title + (parentId === src.parentId ? ' (copy)' : ''), parentId, order, completed: false, completedAt: null, completedCount: 0, comments: [...src.comments], reminders: src.reminders.map(r => ({ ...r, id: uid() })) })
      tasks().filter(k => k.parentId === src.id).forEach(k => copy(k, n.id, k.order)); return n
    }
    const src = tasks().find(x => x.id === id)!; return copy(src, src.parentId, src.order + 0.5)
  })
}
/** Drag-and-drop / move: reparent and place before `beforeId` (or at the end). */
export function moveTask(id: string, to: { projectId: string | null; sectionId: string | null; parentId?: string | null; beforeId?: string | null }) {
  const task = tasks().find(t => t.id === id); if (!task) return
  if (to.beforeId === id) return
  const parentId = to.parentId ?? null
  if (parentId && (parentId === id || descendants(id).some(d => d.id === parentId))) return // no cycles
  const target = { projectId: to.projectId, sectionId: parentId ? null : to.sectionId, parentId }
  const sib = siblings(target, id)
  let order: number
  const bi = to.beforeId ? sib.findIndex(s => s.id === to.beforeId) : -1
  if (bi >= 0) order = bi === 0 ? sib[0].order - 1 : (sib[bi - 1].order + sib[bi].order) / 2
  else order = sib.length ? sib[sib.length - 1].order + 1 : 1
  tx('Task moved', t => {
    t.update('tasks', id, { ...target, order })
    if (target.projectId !== task.projectId) for (const d of descendants(id)) t.update('tasks', d.id, { projectId: target.projectId, sectionId: null })
  })
}
export function nudgeTask(id: string, dir: -1 | 1) {
  const task = tasks().find(t => t.id === id); if (!task) return
  const sib = siblings(task); const i = sib.findIndex(s => s.id === id); const j = i + dir
  if (j < 0 || j >= sib.length) return
  tx('Task moved', t => { t.update('tasks', id, { order: sib[j].order }); t.update('tasks', sib[j].id, { order: task.order }) })
}

// ---------- projects / folders / sections ----------
export function newProjectDefaults(p: Partial<Project> = {}): Omit<Project, 'id' | 'createdAt' | 'updatedAt'> {
  const n = getState().data.projects.length
  return { name: 'Untitled', description: '', color: PROJECT_COLORS[n % PROJECT_COLORS.length], icon: 'circle', startDate: null, targetDate: null, status: 'active', folderId: null, order: n + 1, favorite: false, ...p }
}
export const createProject = (p: Partial<Project>) => tx('Project created', t => t.insert('projects', newProjectDefaults(p)))
export const updateProject = (id: string, p: Partial<Project>) => tx('Project updated', t => t.update('projects', id, p))
export function deleteProject(id: string, mode: 'inbox' | 'delete') {
  tx('Project deleted', t => {
    for (const task of tasks().filter(x => x.projectId === id)) {
      if (mode === 'delete') t.remove('tasks', task.id)
      else t.update('tasks', task.id, { projectId: null, sectionId: null })
    }
    for (const s of getState().data.sections.filter(s => s.projectId === id)) t.remove('sections', s.id)
    for (const g of getState().data.goals.filter(g => g.projectIds.includes(id))) t.update('goals', g.id, { projectIds: g.projectIds.filter(x => x !== id) })
    for (const n of getState().data.notes.filter(n => n.projectId === id)) t.update('notes', n.id, { projectId: null })
    t.remove('projects', id)
  })
}
export const createFolder = (name: string) => tx('Folder created', t => t.insert('folders', { name, order: getState().data.folders.length + 1 } as Omit<Folder, 'id' | 'createdAt' | 'updatedAt'>))
export const renameFolder = (id: string, name: string) => tx('Folder renamed', t => t.update('folders', id, { name }))
export const deleteFolder = (id: string) => tx('Folder deleted', t => { for (const p of getState().data.projects.filter(p => p.folderId === id)) t.update('projects', p.id, { folderId: null }); t.remove('folders', id) })
export const createSection = (projectId: string, name: string) => tx('Section added', t => t.insert('sections', { projectId, name, order: getState().data.sections.filter(s => s.projectId === projectId).length + 1 } as Omit<Section, 'id' | 'createdAt' | 'updatedAt'>))
export const updateSection = (id: string, p: Partial<Section>) => tx('Section updated', t => t.update('sections', id, p))
export function deleteSection(id: string, mode: 'keep' | 'delete') {
  tx('Section deleted', t => {
    for (const task of tasks().filter(x => x.sectionId === id)) { if (mode === 'delete') { for (const d of descendants(task.id)) t.remove('tasks', d.id); t.remove('tasks', task.id) } else t.update('tasks', task.id, { sectionId: null }) }
    t.remove('sections', id)
  })
}
export function moveSection(id: string, dir: -1 | 1) {
  const s = getState().data.sections.find(x => x.id === id); if (!s) return
  const list = getState().data.sections.filter(x => x.projectId === s.projectId).sort((a, b) => a.order - b.order)
  const i = list.findIndex(x => x.id === id), j = i + dir; if (j < 0 || j >= list.length) return
  tx('Section moved', t => { t.update('sections', id, { order: list[j].order }); t.update('sections', list[j].id, { order: s.order }) })
}

// ---------- labels / filters ----------
export const createLabel = (name: string, color = LABEL_COLORS[getState().data.labels.length % LABEL_COLORS.length]) => tx('Label created', t => t.insert('labels', { name: name.replace(/^@/, '').trim(), color } as Omit<Label, 'id' | 'createdAt' | 'updatedAt'>))
export const updateLabel = (id: string, p: Partial<Label>) => tx('Label updated', t => t.update('labels', id, p))
export const deleteLabel = (id: string) => tx('Label deleted', t => { for (const task of tasks().filter(x => x.labelIds.includes(id))) t.update('tasks', task.id, { labelIds: task.labelIds.filter(l => l !== id) }); t.remove('labels', id) })
export const saveFilter = (f: Partial<SavedFilter> & { name: string; query: string }) => tx('Filter saved', t => f.id ? t.update('filters', f.id, f) : t.insert('filters', { color: '#e7e5e4', order: getState().data.filters.length + 1, ...f } as Omit<SavedFilter, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteFilter = (id: string) => tx('Filter deleted', t => t.remove('filters', id))

// ---------- events ----------
export const saveEvent = (e: Partial<CalEvent> & { title: string; date: string }) => tx(e.id ? 'Event updated' : 'Event created', t => e.id ? t.update('events', e.id, e) : t.insert('events', { description: '', location: '', endDate: null, startTime: null, endTime: null, allDay: true, color: '#e7e5e4', tz: getState().prefs.timezone, recurrence: null, reminders: [], exceptions: [], ...e } as Omit<CalEvent, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteEvent = (id: string) => tx('Event deleted', t => t.remove('events', id))
export const deleteEventOccurrence = (id: string, date: string) => tx('Occurrence deleted', t => { const e = t.get('events', id); if (e) t.update('events', id, { exceptions: [...e.exceptions, date] }) })

// ---------- habits ----------
/** Deterministic id for (habit, day) so two devices checking the same habit never create duplicate logs. */
export function stableId(s: string) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
  for (let i = 0; i < s.length; i++) { const k = s.charCodeAt(i); h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233); h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179) }
  const hex = [h1, h2, h3, h4].map(h => (h >>> 0).toString(16).padStart(8, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
export const saveHabit = (h: Partial<Habit> & { name: string }) => tx(h.id ? 'Habit updated' : 'Habit created', t => h.id ? t.update('habits', h.id, h) : t.insert('habits', { description: '', color: '#e7e5e4', schedule: { type: 'daily', days: [], timesPerWeek: 3 }, reminderTime: null, startDate: today(), paused: false, archived: false, ...h } as Omit<Habit, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteHabit = (id: string) => tx('Habit deleted', t => { for (const l of getState().data.habitLogs.filter(l => l.habitId === id)) t.remove('habitLogs', l.id); t.remove('habits', id) })
export function toggleHabit(habitId: string, date: string) {
  const id = stableId(habitId + ':' + date)
  const exists = getState().data.habitLogs.some(l => l.id === id || (l.habitId === habitId && l.date === date))
  tx(exists ? 'Check-in removed' : 'Habit checked', t => {
    if (exists) for (const l of getState().data.habitLogs.filter(l => l.habitId === habitId && l.date === date)) t.remove('habitLogs', l.id)
    else t.insert('habitLogs', { id, habitId, date })
  })
}

// ---------- notes ----------
export const saveNote = (n: Partial<Note>) => tx(n.id ? 'Note saved' : 'Note created', t => n.id ? t.update('notes', n.id, n) : t.insert('notes', { title: '', html: '', folderId: null, tags: [], pinned: false, archived: false, projectId: null, goalId: null, ...n } as Omit<Note, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteNote = (id: string) => tx('Note deleted', t => { t.remove('notes', id); for (const k of tasks().filter(x => x.noteId === id)) t.update('tasks', k.id, { noteId: null }) })
export const saveNoteFolder = (name: string, id?: string) => tx('Folder saved', t => id ? t.update('noteFolders', id, { name }) : t.insert('noteFolders', { name } as Omit<NoteFolder, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteNoteFolder = (id: string) => tx('Folder deleted', t => { for (const n of getState().data.notes.filter(n => n.folderId === id)) t.update('notes', n.id, { folderId: null }); t.remove('noteFolders', id) })
export function noteToTasks(noteId: string, items: string[], projectId: string | null) {
  return tx(items.length === 1 ? 'Task created from note' : `${items.length} tasks created from note`, t => items.map(title => createTask({ title, projectId, noteId, description: '' }, t)))
}

// ---------- finance ----------
export const saveTransaction = (x: Partial<Transaction> & { amount: number }) => tx(x.id ? 'Transaction updated' : 'Transaction added', t => x.id ? t.update('transactions', x.id, x) : t.insert('transactions', { type: 'expense', currency: getState().prefs.baseCurrency, category: 'Other', date: today(), note: '', ...x } as Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteTransaction = (id: string) => tx('Transaction deleted', t => t.remove('transactions', id))
export const saveBudget = (b: Partial<Budget> & { category: string; amount: number; month: string }) => tx('Budget saved', t => b.id ? t.update('budgets', b.id, b) : t.insert('budgets', { currency: getState().prefs.baseCurrency, ...b } as Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteBudget = (id: string) => tx('Budget deleted', t => t.remove('budgets', id))
export const saveSavings = (s: Partial<SavingsGoal> & { name: string }) => tx('Savings goal saved', t => s.id ? t.update('savingsGoals', s.id, s) : t.insert('savingsGoals', { target: 0, saved: 0, currency: getState().prefs.baseCurrency, targetDate: null, ...s } as Omit<SavingsGoal, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteSavings = (id: string) => tx('Savings goal deleted', t => t.remove('savingsGoals', id))
export const saveCategory = (c: Partial<Category> & { name: string }) => tx('Category saved', t => c.id ? t.update('categories', c.id, c) : t.insert('categories', { type: 'expense', color: '#a8a29e', ...c } as Omit<Category, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteCategory = (id: string) => tx('Category deleted', t => t.remove('categories', id))
export const DEFAULT_EXPENSE = ['Housing', 'Food', 'Transport', 'Utilities', 'Health', 'Shopping', 'Entertainment', 'Education', 'Other']
export const DEFAULT_INCOME = ['Salary', 'Freelance', 'Gifts', 'Investments', 'Other']

// ---------- goals ----------
export const saveGoal = (g: Partial<Goal> & { title: string }) => tx(g.id ? 'Goal updated' : 'Goal created', t => g.id ? t.update('goals', g.id, g) : t.insert('goals', { description: '', period: 'monthly', targetDate: null, status: 'active', milestones: [], projectIds: [], manualProgress: 0, ...g } as Omit<Goal, 'id' | 'createdAt' | 'updatedAt'>))
export const deleteGoal = (id: string) => tx('Goal deleted', t => { t.remove('goals', id); for (const n of getState().data.notes.filter(n => n.goalId === id)) t.update('notes', n.id, { goalId: null }) })

// ---------- notifications ----------
export const pushNotification = (n: Omit<AppNotification, 'id' | 'createdAt' | 'updatedAt' | 'read'>) => tx('', t => t.insert('notifications', { ...n, read: false }))
export const markAllRead = () => tx('', t => { for (const n of getState().data.notifications.filter(n => !n.read)) t.update('notifications', n.id, { read: true }) })
export const clearNotifications = () => tx('Notifications cleared', t => { for (const n of getState().data.notifications) t.remove('notifications', n.id) })

// ---------- export / import ----------
export function exportAll() {
  const s = getState()
  return JSON.stringify({ app: 'DAYFLOW', version: 1, exportedAt: nowISO(), profile: s.profile, prefs: s.prefs, data: s.data }, null, 2)
}
export function exportTasksCSV() {
  const s = getState(); const pn = (id: string | null) => s.data.projects.find(p => p.id === id)?.name ?? 'Inbox'
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const rows = [['Title', 'Description', 'Project', 'Due date', 'Due time', 'Priority', 'Labels', 'Completed', 'Recurring', 'Created', 'Updated']]
  for (const t of s.data.tasks) rows.push([t.title, t.description, pn(t.projectId), t.dueDate ?? '', t.dueTime ?? '', 'P' + t.priority, t.labelIds.map(id => s.data.labels.find(l => l.id === id)?.name).join(' '), String(t.completed), t.recurrence ? 'yes' : '', t.createdAt, t.updatedAt])
  return rows.map(r => r.map(esc).join(',')).join('\n')
}
/**
 * Imports a DAYFLOW export. Records this account already has are skipped, so importing the same file
 * twice adds nothing. Every other record gets a NEW id (derived from this account + the original id), with all references between imported
 * records (project, section, parent task, labels, habit…) rewritten to match. This matters for cloud
 * accounts: an export from another account still carries that account's ids, which the server would
 * refuse forever. Imported records are stamped as edited now so they count as the newest version.
 */
export function importAll(json: string): { added: number; error?: string } {
  let parsed: { app?: string; data?: Record<string, { id: string }[]> }
  try { parsed = JSON.parse(json) } catch { return { added: 0, error: 'That file is not valid JSON.' } }
  if (parsed.app !== 'DAYFLOW' || !parsed.data) return { added: 0, error: 'This is not a DAYFLOW export file.' }
  const current = getState().data as unknown as Record<string, { id: string }[]>
  const incoming: [string, Record<string, unknown>][] = []
  const idMap = new Map<string, string>()
  for (const [col, rows] of Object.entries(parsed.data)) {
    if (!(col in current) || !Array.isArray(rows)) continue
    const have = new Set(current[col].map(x => x.id))
    for (const r of rows) {
      if (!r || typeof r.id !== 'string' || have.has(r.id) || idMap.has(r.id)) continue
      // New id derived from (this account, original id): importing the same file again maps to the
      // same ids and is skipped, while another account always gets different ids.
      const nid = stableId(`${getState().userId}:import:${r.id}`)
      idMap.set(r.id, nid) // also when already imported, so references from other records still resolve
      if (!have.has(nid)) incoming.push([col, r as unknown as Record<string, unknown>])
    }
  }
  const remap = (v: unknown): unknown => typeof v === 'string' ? (idMap.get(v) ?? v) : Array.isArray(v) ? v.map(remap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x)])) : v
  const stamp = nowISO()
  let added = 0
  tx('Data imported', t => {
    for (const [col, r] of incoming) {
      const rec: Record<string, unknown> = { ...(remap(r) as Record<string, unknown>), updatedAt: stamp }
      if (col === 'habitLogs') rec.id = stableId(String(rec.habitId) + ':' + String(rec.date)) // keep the one-log-per-day id scheme
      if (current[col].some(x => x.id === rec.id) || (t.changes as { col: string; id: unknown }[]).some(c => c.col === col && c.id === rec.id)) continue
      ;(t.changes as unknown[]).push({ col, id: rec.id, before: null, after: rec }); added++
    }
  })
  return { added }
}
