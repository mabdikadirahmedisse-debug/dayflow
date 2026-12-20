import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeServer } from './helpers/fakeSupabase'
import { device } from './helpers/device'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const at = (iso: string) => vi.setSystemTime(new Date(iso))
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); at('2026-12-20T10:00:00Z') })
afterEach(() => { vi.useRealTimers() })

type T = { id: string; title: string; completed: boolean; dueDate: string | null; priority: number; labelIds: string[]; projectId: string | null; sectionId: string | null; parentId: string | null; order: number; recurrence: unknown; comments: unknown[]; updatedAt: string }

async function setup(user = A, server = new FakeServer()) {
  const d = await device(server, user)
  const activity = await import('../src/lib/activity')
  activity.startActivityLog()
  const a = d.actions
  const all = () => d.store.getState().data.tasks as unknown as T[]
  const get = (id: string) => all().find(t => t.id === id)
  let clock = Date.parse('2026-12-20T10:00:00Z')
  const tick = () => { clock += 1000; at(new Date(clock).toISOString()) }
  return { ...d, server, activity, a, all, get, tick }
}

describe('bulk actions', () => {
  it('complete, reschedule, priority and labels apply to every selected task in one undoable step', async () => {
    const d = await setup()
    const ids = ['one', 'two', 'three'].map(n => d.a.createTask({ title: n }).id)
    const lbl = d.a.createLabel('work').id
    d.tick(); expect(d.a.bulkReschedule(ids, '2026-12-24')).toBe(3)
    d.tick(); expect(d.a.bulkPriority(ids, 1)).toBe(3)
    d.tick(); expect(d.a.bulkLabels(ids, [lbl], [])).toBe(3)
    d.tick(); const r = d.a.bulkComplete(ids)
    expect(r).toEqual({ done: 'completed', count: 3 })
    expect(ids.every(id => d.get(id)!.completed && d.get(id)!.dueDate === '2026-12-24' && d.get(id)!.priority === 1 && d.get(id)!.labelIds.includes(lbl))).toBe(true)
    expect(d.store.getState().data.completions).toHaveLength(3)
    // One undo reverts the whole bulk completion (tasks and completion history).
    d.tick(); expect(d.store.undoAction()).toMatchObject({ ok: true })
    expect(ids.every(id => !d.get(id)!.completed)).toBe(true)
    expect(d.store.getState().data.completions).toHaveLength(0)
    d.tick(); d.store.undoAction() // labels
    expect(ids.every(id => d.get(id)!.labelIds.length === 0)).toBe(true)
    d.tick(); expect(d.a.bulkLabels(ids, [lbl], [])).toBe(3)
    d.tick(); expect(d.a.bulkLabels(ids, [], [lbl])).toBe(3)
    expect(ids.every(id => d.get(id)!.labelIds.length === 0)).toBe(true)
  })

  it('completing an all-completed selection reopens it; recurring tasks roll forward instead of closing', async () => {
    const d = await setup()
    const daily = d.a.createTask({ title: 'daily', dueDate: '2026-12-20', recurrence: { freq: 'day', interval: 1 } }).id
    const once = d.a.createTask({ title: 'once' }).id
    d.tick(); d.a.bulkComplete([daily, once])
    expect(d.get(daily)!.completed).toBe(false)
    expect(d.get(daily)!.dueDate).toBe('2026-12-21')
    expect(d.get(once)!.completed).toBe(true)
    d.tick(); expect(d.a.bulkComplete([once])).toEqual({ done: 'reopened', count: 1 })
    expect(d.get(once)!.completed).toBe(false)
  })

  it('a selected parent and its selected subtask are completed once, without errors', async () => {
    const d = await setup()
    const p = d.a.createTask({ title: 'parent' }).id
    const c = d.a.createTask({ title: 'child', parentId: p }).id
    d.tick(); expect(d.a.bulkComplete([c, p]).count).toBe(2)
    expect(d.get(p)!.completed && d.get(c)!.completed).toBe(true)
    expect(d.store.getState().data.completions).toHaveLength(2)
  })

  it('bulk delete removes subtasks with their parent and undo restores every one', async () => {
    const d = await setup()
    const p = d.a.createTask({ title: 'parent' }).id
    const c = d.a.createTask({ title: 'child', parentId: p }).id
    const g = d.a.createTask({ title: 'grandchild', parentId: c }).id
    const other = d.a.createTask({ title: 'other' }).id
    d.tick(); expect(d.a.bulkDelete([p, c, other])).toBe(4)
    expect(d.all()).toHaveLength(0)
    d.tick(); d.store.undoAction()
    expect(d.all().map(t => t.id).sort()).toEqual([p, c, g, other].sort())
    expect(d.get(g)!.parentId).toBe(c)
  })

  it('bulk move carries subtasks to the new project, keeps order and leaves no orphans', async () => {
    const d = await setup()
    const proj = d.a.createProject({ name: 'Work' }).id
    const sec = d.a.createSection(proj, 'Next').id
    const a1 = d.a.createTask({ title: 'a1' }).id
    const a2 = d.a.createTask({ title: 'a2' }).id
    const kid = d.a.createTask({ title: 'kid', parentId: a1 }).id
    d.tick(); expect(d.a.bulkMove([a2, a1, kid], proj, sec)).toBe(2)
    expect(d.get(a1)).toMatchObject({ projectId: proj, sectionId: sec, parentId: null })
    expect(d.get(kid)).toMatchObject({ projectId: proj, parentId: a1 })
    expect(d.get(a1)!.order).toBeLessThan(d.get(a2)!.order)
  })

  it('bulk changes sync to another device as single records (no duplicates)', async () => {
    const server = new FakeServer()
    const d1 = await setup(A, server)
    const ids = ['x', 'y'].map(n => d1.a.createTask({ title: n }).id)
    await d1.sync.syncNow()
    d1.tick(); d1.a.bulkPriority(ids, 2); d1.a.bulkReschedule(ids, '2026-12-31')
    await d1.sync.syncNow()
    const d2 = await setup(A, server)
    await d2.sync.syncNow()
    expect(d2.all()).toHaveLength(2)
    expect(d2.all().every(t => t.priority === 2 && t.dueDate === '2026-12-31')).toBe(true)
  })
})

describe('undo is reliable', () => {
  it('an undo button undoes exactly its own action, even after later actions', async () => {
    const d = await setup()
    const x = d.a.createTask({ title: 'x' }).id, y = d.a.createTask({ title: 'y' }).id
    d.tick(); d.a.updateTask(x, { priority: 1 }); const first = d.store.lastUndoId()
    d.tick(); d.a.updateTask(y, { priority: 2 })
    d.tick(); expect(d.store.undoAction(first)).toMatchObject({ ok: true })
    expect(d.get(x)!.priority).toBe(4)
    expect(d.get(y)!.priority).toBe(2) // the later, unrelated action is kept
  })
  it('refuses to undo when the record changed again afterwards, and changes nothing', async () => {
    const d = await setup()
    const x = d.a.createTask({ title: 'x' }).id
    d.tick(); d.a.updateTask(x, { title: 'renamed' }); const id = d.store.lastUndoId()
    d.tick(); d.a.updateTask(x, { priority: 1 })
    const r = d.store.undoAction(id)
    expect(r.ok).toBe(false)
    expect(d.get(x)).toMatchObject({ title: 'renamed', priority: 1 })
  })
  it('refuses to undo over a newer edit that arrived from another device', async () => {
    const server = new FakeServer()
    const d1 = await setup(A, server)
    const x = d1.a.createTask({ title: 'x' }).id; await d1.sync.syncNow()
    const d2 = await setup(A, server); await d2.sync.syncNow()
    d1.tick(); d1.a.updateTask(x, { title: 'mine' }); const id = d1.store.lastUndoId(); await d1.sync.syncNow()
    d2.tick(); await d2.sync.syncNow(); d2.a.updateTask(x, { title: 'from phone' }); await d2.sync.syncNow()
    await d1.sync.syncNow()
    expect(d1.get(x)!.title).toBe('from phone')
    expect(d1.store.undoAction(id).ok).toBe(false)
    expect(d1.get(x)!.title).toBe('from phone')
  })
  it('still undoes after its own change made a round trip through the server', async () => {
    const d = await setup()
    const x = d.a.createTask({ title: 'x' }).id; await d.sync.syncNow()
    d.tick(); d.a.updateTask(x, { title: 'y' }); const id = d.store.lastUndoId()
    await d.sync.syncNow(); d.tick(); await d.sync.syncNow()
    expect(d.store.undoAction(id)).toMatchObject({ ok: true })
    expect(d.get(x)!.title).toBe('x')
  })
})

describe('activity history', () => {
  it('records task and project changes with fields, actor and device, newest last', async () => {
    const d = await setup()
    const p = d.a.createProject({ name: 'Home' }).id
    d.tick(); const t = d.a.createTask({ title: 'Paint', projectId: p }).id
    d.tick(); d.a.updateTask(t, { dueDate: '2026-12-22', priority: 1 })
    const log = d.store.getState().data.activity
    expect(log.map(e => e.action)).toEqual(['Project created', 'Task added', 'Task updated'])
    expect(log[2].items[0]).toMatchObject({ col: 'tasks', id: t, title: 'Paint', op: 'updated', fields: ['due date', 'priority'] })
    expect(log[2].projectIds).toEqual([p])
    expect(log[2].actor).toBe('Test')
    expect(typeof log[2].device).toBe('string')
  })
  it('undo is recorded too, and history entries are never undone themselves', async () => {
    const d = await setup()
    const t = d.a.createTask({ title: 'x' }).id
    d.tick(); d.a.updateTask(t, { priority: 1 })
    d.tick(); d.store.undoAction()
    const log = d.store.getState().data.activity
    expect(log.map(e => e.action)).toEqual(['Task added', 'Task updated', 'Undid: Task updated'])
    expect(log[2].kind).toBe('undo')
  })
  it('housekeeping changes and other areas (notes, finance) are not recorded', async () => {
    const d = await setup()
    d.a.saveNote({ title: 'n' }); d.a.saveTransaction({ amount: 5 }); d.a.pushNotification({ title: 'x', body: '', kind: 'system' })
    expect(d.store.getState().data.activity).toHaveLength(0)
  })
  it('deleted tasks can be restored from history with their subtasks, links repaired if needed', async () => {
    const d = await setup()
    const p = d.a.createProject({ name: 'Trip' }).id
    const parent = d.a.createTask({ title: 'Pack', projectId: p }).id
    const kid = d.a.createTask({ title: 'Socks', parentId: parent, projectId: p }).id
    d.tick(); d.a.bulkDelete([parent])
    d.tick(); d.a.deleteProject(p, 'delete')
    const entry = d.store.getState().data.activity.find(e => e.action.startsWith('Deleted'))!
    expect(d.activity.restorable(entry)).toBe(2)
    d.tick(); expect(d.activity.restoreActivity(entry.id)).toBe(2)
    expect(d.get(parent)).toMatchObject({ title: 'Pack', projectId: null }) // project is gone: back to Inbox
    expect(d.get(kid)).toMatchObject({ parentId: parent })
    const after = d.store.getState().data.activity.find(e => e.id === entry.id)!
    expect(after.restoredAt).toBeTruthy()
    expect(d.activity.restorable(after)).toBe(0)
    expect(d.activity.restoreActivity(entry.id)).toBe(0) // restoring twice creates no duplicates
    expect(d.all().filter(t => t.id === parent)).toHaveLength(1)
  })
  it('a restored task syncs to the server even though the server holds its delete', async () => {
    const server = new FakeServer()
    const d = await setup(A, server)
    const t = d.a.createTask({ title: 'keep me' }).id; await d.sync.syncNow()
    d.tick(); d.a.deleteTask(t); await d.sync.syncNow()
    const e = d.store.getState().data.activity.at(-1)!
    d.tick(); d.activity.restoreActivity(e.id); await d.sync.syncNow()
    const d2 = await setup(A, server); await d2.sync.syncNow()
    expect(d2.get(t)?.title).toBe('keep me')
    expect(d2.store.getState().data.activity.length).toBeGreaterThan(0) // history syncs between devices
  })
  it('history is private: another account never receives it', async () => {
    const server = new FakeServer()
    const a = await setup(A, server); a.a.createTask({ title: 'secret' }); await a.sync.syncNow()
    const b = await setup(B, server); await b.sync.syncNow()
    expect(b.store.getState().data.activity).toHaveLength(0)
    expect(b.all()).toHaveLength(0)
  })
  it('very large deletions keep the entry but skip the snapshot (server row limit)', async () => {
    const d = await setup()
    const ids = Array.from({ length: 400 }, (_, i) => d.a.createTask({ title: 'x'.repeat(600) + i }).id)
    d.tick(); d.a.bulkDelete(ids)
    const e = d.store.getState().data.activity.at(-1)!
    expect(e.count).toBe(400); expect(e.items).toHaveLength(100); expect(e.snapshot).toBeNull()
    expect(JSON.stringify(e).length).toBeLessThan(256 * 1024)
  })
  it('pruning drops old snapshots and old entries without touching tasks', async () => {
    const d = await setup()
    const t = d.a.createTask({ title: 'x' }).id; d.tick(); d.a.deleteTask(t)
    at('2027-02-01T10:00:00Z'); d.activity.pruneActivity()
    expect(d.store.getState().data.activity.every(e => e.snapshot === null)).toBe(true)
    at('2027-07-01T10:00:00Z'); d.activity.pruneActivity()
    expect(d.store.getState().data.activity).toHaveLength(0)
    expect(d.store.canUndo()).toBe(true) // pruning is not an undoable action
  })
})

describe('project duplication', () => {
  async function sample() {
    const d = await setup()
    const lbl = d.a.createLabel('home').id
    const p = d.a.createProject({ name: 'Move' })
    const s1 = d.a.createSection(p.id, 'Before').id, s2 = d.a.createSection(p.id, 'After').id
    const t1 = d.a.createTask({ title: 'Book van', projectId: p.id, sectionId: s1, labelIds: [lbl], dueDate: '2026-12-28', comments: [{ id: 'c', text: 'call', at: 'x' }] }).id
    const t1a = d.a.createTask({ title: 'Compare prices', projectId: p.id, parentId: t1 }).id
    const done = d.a.createTask({ title: 'Old done', projectId: p.id, sectionId: s2 }).id
    d.a.toggleComplete(done)
    const doneKid = d.a.createTask({ title: 'open under done', projectId: p.id, parentId: done }).id
    return { d, lbl, p, s1, s2, t1, t1a, done, doneKid }
  }
  it('copies sections, tasks, subtasks and labels with new ids and correct links', async () => {
    const { d, lbl, p, s1, t1, t1a } = await sample()
    const before = JSON.stringify(d.store.getState().data.tasks.filter(t => t.projectId === p.id))
    d.tick(); const copy = d.a.duplicateProject(p.id)!
    expect(copy.id).not.toBe(p.id); expect(copy.name).toBe('Move (copy)')
    const secs = d.store.getState().data.sections.filter(s => s.projectId === copy.id)
    expect(secs.map(s => s.name)).toEqual(['Before', 'After'])
    const ct = d.all().filter(t => t.projectId === copy.id)
    const van = ct.find(t => t.title === 'Book van')!, kid = ct.find(t => t.title === 'Compare prices')!
    expect(van.id).not.toBe(t1); expect(kid.id).not.toBe(t1a)
    expect(van.sectionId).toBe(secs[0].id); expect(van.sectionId).not.toBe(s1)
    expect(kid.parentId).toBe(van.id)
    expect(van.labelIds).toEqual([lbl]); expect(van.dueDate).toBe('2026-12-28'); expect(van.comments).toHaveLength(1)
    expect(ct.some(t => t.title === 'Old done')).toBe(false) // completed tasks are off by default
    expect(ct.find(t => t.title === 'open under done')!.parentId).toBeNull() // parent left out → top level
    expect(new Set(d.all().map(t => t.id)).size).toBe(d.all().length) // no id collisions
    expect(JSON.stringify(d.store.getState().data.tasks.filter(t => t.projectId === p.id))).toBe(before) // original untouched
  })
  it('respects the chosen options (template mode)', async () => {
    const { d, p } = await sample()
    const copy = d.a.duplicateProject(p.id, { sections: false, tasks: true, subtasks: false, completed: true, labels: false, dates: false, comments: false }, 'Template')!
    expect(copy.name).toBe('Template')
    expect(d.store.getState().data.sections.filter(s => s.projectId === copy.id)).toHaveLength(0)
    const ct = d.all().filter(t => t.projectId === copy.id)
    expect(ct.map(t => t.title).sort()).toEqual(['Book van', 'Old done'])
    expect(ct.every(t => t.sectionId === null && t.labelIds.length === 0 && t.dueDate === null && t.comments.length === 0 && t.parentId === null)).toBe(true)
  })
  it('is one undoable step and syncs without touching the original on the server', async () => {
    const server = new FakeServer()
    const d = await setup(A, server)
    const p = d.a.createProject({ name: 'P' }); d.a.createTask({ title: 'a', projectId: p.id }); await d.sync.syncNow()
    const rowsBefore = [...server.table('tasks').values()].map(r => JSON.stringify(r.data))
    d.tick(); const copy = d.a.duplicateProject(p.id)!; await d.sync.syncNow()
    expect([...server.table('tasks').values()]).toHaveLength(2)
    expect(rowsBefore.every(r => [...server.table('tasks').values()].some(x => JSON.stringify(x.data) === r))).toBe(true)
    d.tick(); d.store.undoAction()
    expect(d.store.getState().data.projects.some(x => x.id === copy.id)).toBe(false)
    expect(d.all()).toHaveLength(1)
  })
})

describe('selection', () => {
  it('toggle, Shift-range in display order, prune and clear', async () => {
    vi.resetModules()
    const s = await import('../src/lib/selection')
    const order = ['a', 'b', 'c', 'd', 'e']
    expect(s.isSelecting()).toBe(false)
    s.toggleSelect('b'); s.selectRange('d', order)
    expect([...s.getSelection().ids].sort()).toEqual(['b', 'c', 'd'])
    s.toggleSelect('c'); expect(s.getSelection().ids.has('c')).toBe(false)
    s.pruneSelection(id => id !== 'd'); expect([...s.getSelection().ids]).toEqual(['b'])
    s.toggleSelect('b'); expect(s.isSelecting()).toBe(true) // stays in selection mode with nothing picked
    s.clearSelection(); expect(s.isSelecting()).toBe(false)
    s.startSelecting(); expect(s.isSelecting()).toBe(true); expect(s.getSelection().ids.size).toBe(0)
    s.selectRange('c', order); expect([...s.getSelection().ids]).toEqual(['c']) // no anchor yet: just toggles
  })
  it('names devices in plain words for the activity log', async () => {
    const { deviceName } = await import('../src/lib/activity')
    expect(deviceName('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Chrome on Android')
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone')
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows')
  })
})

describe('import', () => {
  it('does not copy another account’s activity history', async () => {
    const a = await setup(A); a.a.createTask({ title: 'x' }); const file = a.a.exportAll()
    const b = await setup(B); const r = b.a.importAll(file)
    expect(r.added).toBe(1)
    expect(b.store.getState().data.activity.map(e => e.action)).toEqual(['Data imported'])
  })
})
