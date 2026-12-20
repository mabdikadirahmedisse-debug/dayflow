import { Activity, ActivityCol, ActivityItem } from './types'
import { Change, getState, setRecorder, tx, commitQuiet } from './store'
import { nowISO, uid } from './util'

/**
 * Private activity history. Every labelled change to tasks, projects, sections or labels (and every
 * undo) is recorded as one entry in the `activity` collection, which syncs like any other collection
 * and is protected by the same per-account row-level security. Deletions keep a snapshot of the
 * removed records so they can be restored later from the Activity page.
 */
const TRACKED: ActivityCol[] = ['tasks', 'projects', 'sections', 'labels']
const FIELD: Record<string, string> = {
  title: 'title', description: 'description', dueDate: 'due date', dueTime: 'time', durationMin: 'duration', priority: 'priority',
  projectId: 'project', sectionId: 'section', parentId: 'parent task', labelIds: 'labels', recurrence: 'repeat', reminders: 'reminders',
  comments: 'comments', links: 'links', completed: 'completion', archived: 'archive', order: 'position', name: 'name', color: 'color',
  icon: 'icon', status: 'status', favorite: 'favorite', folderId: 'folder', startDate: 'start date', targetDate: 'target date',
}
export const SNAPSHOT_MAX = 200 * 1024 // stays well under the server's 256 KB row limit
export const SNAPSHOT_DAYS = 30, HISTORY_DAYS = 180, HISTORY_MAX = 2000

type Rec = { id: string } & Record<string, unknown>
const isTracked = (c: string): c is ActivityCol => (TRACKED as string[]).includes(c)
export const TITLE_MAX = 120
export function titleOf(col: ActivityCol, r: Rec | null): string {
  if (!r) return ''
  const s = String(col === 'labels' ? '@' + r.name : (col === 'tasks' ? r.title : r.name) ?? '')
  return s.length > TITLE_MAX ? s.slice(0, TITLE_MAX - 1) + '…' : s
}
function changedFields(before: Rec, after: Rec): string[] {
  const out: string[] = []
  for (const k of Object.keys(FIELD)) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out.push(FIELD[k])
  return out
}
export function deviceName(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

/** Builds the activity entry for one change set (null when nothing tracked changed). */
export function buildActivity(label: string, changes: Change[], kind: Activity['kind']): Activity | null {
  const rel = changes.filter(c => isTracked(c.col)) as (Change & { col: ActivityCol })[]
  const items: ActivityItem[] = []
  const projectIds = new Set<string>()
  const removed: Activity['snapshot'] = []
  for (const c of rel) {
    const b = c.before as Rec | null, a = c.after as Rec | null, r = (a ?? b)!
    const op: ActivityItem['op'] = !b ? 'created' : !a ? 'deleted' : 'updated'
    const fields = op === 'updated' ? changedFields(b!, a!) : undefined
    if (op === 'updated' && !fields!.length) continue
    items.push({ col: c.col, id: c.id, title: titleOf(c.col, r), op, ...(fields ? { fields } : {}) })
    for (const x of [b, a]) if (x) { if (c.col === 'projects') projectIds.add(x.id); else if (typeof x.projectId === 'string') projectIds.add(x.projectId) }
    if (op === 'deleted') removed.push({ col: c.col, record: b! })
  }
  if (!items.length) return null
  // Links the deletion removed from records that were kept (tasks moved to the Inbox, labels taken off).
  const gone = new Set(removed.map(x => x.record.id)), relinks: NonNullable<Activity['relinks']> = []
  if (gone.size) for (const c of rel) {
    if (c.col !== 'tasks' || !c.before || !c.after) continue
    const b = c.before as Rec, a = c.after as Rec
    for (const f of ['projectId', 'sectionId', 'parentId'] as const) if (typeof b[f] === 'string' && gone.has(b[f] as string) && a[f] !== b[f]) relinks.push({ id: c.id, field: f, value: b[f] as string })
    for (const l of (b.labelIds as string[] | undefined) ?? []) if (gone.has(l) && !((a.labelIds as string[] | undefined) ?? []).includes(l)) relinks.push({ id: c.id, field: 'labelIds', value: l })
  }
  const fits = removed.length > 0 && JSON.stringify(removed).length + JSON.stringify(relinks).length <= SNAPSHOT_MAX
  const snapshot = fits ? removed : null
  const s = getState(), at = nowISO()
  return {
    id: uid(), createdAt: at, updatedAt: at, at, kind,
    action: kind === 'undo' ? `Undid: ${label}` : label,
    actor: s.profile?.name || s.profile?.email || 'You', device: deviceName(),
    items: items.slice(0, 100), count: items.length, projectIds: [...projectIds].slice(0, 200), snapshot, relinks: fits && relinks.length ? relinks : null, restoredAt: null,
  }
}

export function startActivityLog() {
  setRecorder((label, changes, kind) => { const a = buildActivity(label, changes, kind); return a ? [{ col: 'activity', record: a }] : [] })
}

/** Records in this entry's snapshot that no longer exist (i.e. can be restored). */
export function restorable(a: Activity): number {
  if (!a.snapshot || a.restoredAt) return 0
  const d = getState().data as unknown as Record<string, { id: string }[]>
  return a.snapshot.filter(x => !d[x.col].some(r => r.id === x.record.id)).length
}

/**
 * Restores the records an entry deleted, with their original ids (so links between them, and to
 * completions, still work). A link to something that no longer exists is cleared: a task whose
 * project is gone goes to the Inbox, a subtask whose parent is gone becomes a top-level task.
 * One undoable step.
 */
export function restoreActivity(id: string): number {
  const a = getState().data.activity.find(x => x.id === id); if (!a?.snapshot) return 0
  const d = getState().data
  const missing = a.snapshot.filter(x => !(d[x.col] as { id: string }[]).some(r => r.id === x.record.id))
  if (!missing.length) return 0
  const back = new Set(missing.map(x => x.record.id))
  const exists = (col: 'projects' | 'sections' | 'tasks', rid: unknown) => typeof rid === 'string' && (back.has(rid) || d[col].some(r => r.id === rid))
  const stamp = nowISO()
  tx(`Restored ${missing.length} item${missing.length === 1 ? '' : 's'}`, t => {
    for (const x of missing) {
      const r: Rec = { ...x.record, updatedAt: stamp }
      if (x.col === 'tasks') {
        if (r.projectId && !exists('projects', r.projectId)) { r.projectId = null; r.sectionId = null }
        if (r.sectionId && !exists('sections', r.sectionId)) r.sectionId = null
        if (r.parentId && !exists('tasks', r.parentId)) r.parentId = null
      }
      if (x.col === 'sections' && !exists('projects', r.projectId)) continue // a section needs its project
      t.changes.push({ col: x.col, id: r.id, before: null, after: r })
    }
    // Put back links the deletion removed, unless the record has been placed somewhere else since.
    for (const r of a.relinks ?? []) {
      if (!back.has(r.value)) continue
      const cur = t.get('tasks', r.id); if (!cur) continue
      if (r.field === 'labelIds') { if (!cur.labelIds.includes(r.value)) t.update('tasks', r.id, { labelIds: [...cur.labelIds, r.value] }) }
      else if (r.field === 'projectId') { if (cur.projectId === null) t.update('tasks', r.id, { projectId: r.value, sectionId: null }) }
      else if (r.field === 'sectionId') { const sec = t.get('sections', r.value); if (cur.sectionId === null && !cur.parentId && sec && cur.projectId === sec.projectId) t.update('tasks', r.id, { sectionId: r.value }) }
      else if (cur.parentId === null) { const p = t.get('tasks', r.value); if (p && p.projectId === cur.projectId) t.update('tasks', r.id, { parentId: r.value, sectionId: null }) }
    }
    t.update('activity', a.id, { restoredAt: stamp })
  })
  return missing.length
}

/** Keeps history bounded: snapshots older than 30 days are dropped, entries older than 180 days
 *  (or beyond the newest 2000) are removed. Not undoable and not itself recorded. */
export function pruneActivity(now = Date.now()) {
  const list = [...getState().data.activity].sort((x, y) => y.at.localeCompare(x.at))
  const changes: Change[] = []
  list.forEach((a, i) => {
    const age = (now - Date.parse(a.at)) / 864e5
    if (i >= HISTORY_MAX || age > HISTORY_DAYS) changes.push({ col: 'activity', id: a.id, before: a, after: null })
    else if (a.snapshot && age > SNAPSHOT_DAYS) changes.push({ col: 'activity', id: a.id, before: a, after: { ...a, snapshot: null, updatedAt: nowISO() } })
  })
  if (changes.length) commitQuiet(changes)
  return changes.length
}
