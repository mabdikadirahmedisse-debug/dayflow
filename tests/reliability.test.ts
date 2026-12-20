import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeServer } from './helpers/fakeSupabase'
import { device } from './helpers/device'
import { buildPushRows, chunkRows, isPermanentRowError, mergeOutboxes, mergeTabData } from '../src/lib/syncCore'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const at = (iso: string) => vi.setSystemTime(new Date(iso))
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); at('2026-12-20T10:00:00Z') })
afterEach(() => { vi.useRealTimers() })

describe('a queued edit never becomes a delete', () => {
  it('an edit whose record is missing locally is dropped, not uploaded as a delete', () => {
    const r = buildPushRows([{ id: 'gone', deleted: false, ts: '2026-12-20T10:00:00Z' }, { id: 'del', deleted: true, ts: '2026-12-20T10:00:01Z' }], [], A)
    expect(r.orphaned).toEqual(['gone'])
    expect(r.rows).toEqual([{ id: 'del', user_id: A, data: null, deleted: true, updated_at: '2026-12-20T10:00:01Z' }])
  })
})

describe('two browser tabs of the same account', () => {
  it('merging the other tab’s data keeps this tab’s unsaved edits and deletes', () => {
    const mine = { tasks: [{ id: 'x', updatedAt: '2', title: 'my edit' }, { id: 'y', updatedAt: '1' }] }
    const theirs = { tasks: [{ id: 'x', updatedAt: '1', title: 'old' }, { id: 'y', updatedAt: '1' }, { id: 'z', updatedAt: '1', title: 'theirs new' }] }
    const out = mergeTabData(mine as never, theirs as never, [{ col: 'tasks', id: 'x', deleted: false, ts: '2' }, { col: 'tasks', id: 'y', deleted: true, ts: '2' }]) as unknown as typeof theirs
    expect(out.tasks.map(t => t.id).sort()).toEqual(['x', 'z'])
    expect(out.tasks.find(t => t.id === 'x')!.title).toBe('my edit')
  })
  it('queues are merged; the later entry per record wins', () => {
    const m = mergeOutboxes([{ col: 'tasks', id: 'x', deleted: false, ts: '2026-12-20T10:00:00Z' }], [{ col: 'tasks', id: 'x', deleted: true, ts: '2026-12-20T10:00:05Z' }, { col: 'notes', id: 'n', deleted: false, ts: '2026-12-20T10:00:01Z' }])
    expect(m).toHaveLength(2)
    expect(m.find(o => o.id === 'x')!.deleted).toBe(true)
  })
  it('end to end: a fresh edit survives the other tab saving, and is uploaded, not deleted', async () => {
    const server = new FakeServer()
    const tab1 = await device(server, A)
    const t = tab1.addTask('original'); await tab1.sync.syncNow()
    const staleCopy = JSON.stringify(tab1.store.getState().data)
    at('2026-12-20T10:01:00Z'); tab1.store.tx('edit', x => x.update('tasks', t.id, { title: 'fresh edit' } as never))
    at('2026-12-20T10:01:00.050Z'); tab1.store.tx('new', x => { x.insert('notes', { title: 'n' } as never) })
    // The other tab saves its (older) copy, which doesn't contain the fresh edit.
    tab1.store.applyOtherTab('data', staleCopy)
    expect(tab1.tasks()[0].title).toBe('fresh edit')
    await tab1.sync.syncNow()
    expect(server.rowsOf(A, 'tasks')[0]).toMatchObject({ deleted: false, data: { title: 'fresh edit' } })
  })
  it('the other tab’s queued changes are adopted, so closing that tab loses nothing', async () => {
    const server = new FakeServer()
    const tab1 = await device(server, A)
    tab1.store.applyOtherTab('outbox', JSON.stringify([{ col: 'tasks', id: 'from-tab-2', deleted: true, ts: '2026-12-20T10:00:00Z' }]))
    expect(tab1.store.getState().outbox.map(o => o.id)).toContain('from-tab-2')
  })
})

describe('upload queue', () => {
  it('uploads a large offline backlog in one sync, in size-limited requests', async () => {
    const server = new FakeServer()
    const d = await device(server, A)
    d.store.tx('bulk', t => { for (let i = 0; i < 1200; i++) t.insert('tasks', { title: 'task ' + i } as never) })
    expect(await d.sync.syncNow()).toBe(true)
    expect(server.rowsOf(A, 'tasks')).toHaveLength(1200)
    expect(d.store.getState().outbox).toEqual([])
    expect(Math.max(...server.batches)).toBeLessThanOrEqual(200)
  })
  it('splits requests by size too', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ id: String(i), body: 'x'.repeat(200_000) }))
    const chunks = chunkRows(rows)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.flat()).toHaveLength(10)
    for (const c of chunks) expect(JSON.stringify(c).length).toBeLessThanOrEqual(900 * 1024 + 200_100)
  })
  it('classifies errors: refusals are permanent, network problems are not', () => {
    expect(isPermanentRowError('new row violates row-level security policy for table "tasks"')).toBe(true)
    expect(isPermanentRowError('new row for relation "notes" violates check constraint "notes_data_size"')).toBe(true)
    expect(isPermanentRowError('TypeError: Failed to fetch')).toBe(false)
    expect(isPermanentRowError('JWT expired')).toBe(false)
    expect(isPermanentRowError('503 Service Unavailable')).toBe(false)
  })
  it('one row the server refuses is set aside; every other change still syncs; retry works', async () => {
    const server = new FakeServer()
    const d = await device(server, A)
    const ok1 = d.addTask('fine 1'), bad = d.addTask('collides'), ok2 = d.addTask('fine 2')
    // Another account already owns this id on the server (e.g. a bad import from an older version).
    server.table('tasks').set(bad.id, { id: bad.id, user_id: B, data: { title: 'not yours' }, deleted: false, updated_at: 0, synced_at: 0 })
    expect(await d.sync.syncNow()).toBe(true)
    expect(server.rowsOf(A, 'tasks').map(r => r.id).sort()).toEqual([ok1.id, ok2.id].sort())
    expect(d.store.getState().outbox).toEqual([])
    expect(d.sync.getFailed().map(f => f.id)).toEqual([bad.id])
    expect(d.sync.getSyncStatus()).toMatchObject({ state: 'error', message: expect.stringMatching(/couldn’t be saved/) })
    expect(d.tasks().map(t => t.title)).toContain('collides') // still on the device
    expect(server.rowsOf(B, 'tasks')[0].data).toEqual({ title: 'not yours' }) // the other account is untouched
    server.table('tasks').delete(bad.id) // cause removed
    expect(await d.sync.retryFailed()).toBe(true)
    expect(d.sync.getFailed()).toEqual([])
    expect(server.rowsOf(A, 'tasks')).toHaveLength(3)
    expect(d.sync.getSyncStatus().state).toBe('synced')
  })
  it('network errors keep everything queued (nothing is set aside)', async () => {
    const server = new FakeServer()
    const d = await device(server, A)
    d.addTask('x')
    server.failNext = { message: 'TypeError: Failed to fetch' }
    expect(await d.sync.syncNow()).toBe(false)
    expect(d.store.getState().outbox).toHaveLength(1)
    expect(d.sync.getFailed()).toEqual([])
  })
})

describe('importing an export', () => {
  async function exportFrom(server: FakeServer) {
    const src = await device(server, A)
    const p = src.store.tx('p', t => t.insert('projects', { name: 'Work' } as never)) as unknown as { id: string }
    const parent = src.addTask('parent', { projectId: p.id })
    src.addTask('child', { projectId: p.id, parentId: parent.id })
    const h = src.store.tx('h', t => t.insert('habits', { name: 'Read' } as never)) as unknown as { id: string }
    src.actions.toggleHabit(h.id, '2026-12-19')
    await src.sync.syncNow()
    return { json: src.actions.exportAll(), projectId: p.id, habitId: h.id }
  }

  it('into a different account: new ids, references kept, syncs without being refused', async () => {
    const server = new FakeServer()
    const { json, projectId } = await exportFrom(server)
    const dst = await device(server, B)
    expect(dst.actions.importAll(json).added).toBe(5)
    const project = dst.store.getState().data.projects[0]
    expect(project.id).not.toBe(projectId)
    const [parent, child] = ['parent', 'child'].map(n => dst.tasks().find(t => t.title === n)!)
    expect(parent.projectId).toBe(project.id)
    expect((child as unknown as { parentId: string }).parentId).toBe(parent.id)
    const habit = dst.store.getState().data.habits[0], log = dst.store.getState().data.habitLogs[0]
    expect(log.habitId).toBe(habit.id)
    expect(log.id).toBe(dst.actions.stableId(habit.id + ':2026-12-19')) // a later check-in can't duplicate it
    expect(await dst.sync.syncNow()).toBe(true)
    expect(dst.sync.getFailed()).toEqual([])
    expect(server.rowsOf(B, 'tasks')).toHaveLength(2)
    expect(server.rowsOf(A, 'tasks')).toHaveLength(2) // the original account is untouched
  })
  it('importing the same file twice adds nothing the second time', async () => {
    const server = new FakeServer()
    const { json } = await exportFrom(server)
    const dst = await device(server, B)
    dst.actions.importAll(json)
    expect(dst.actions.importAll(json).added).toBe(0)
    expect(dst.tasks()).toHaveLength(2)
  })
  it('into the same account it came from: existing records are skipped', async () => {
    const server = new FakeServer()
    const { json } = await exportFrom(server)
    const same = await device(server, A)
    await same.sync.bootstrap()
    expect(same.actions.importAll(json).added).toBe(0)
  })
})
