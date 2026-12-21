import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeServer, fakeClient, pgTs } from './helpers/fakeSupabase'
import { mergeRows, toMs, pullStart, buildPushRows, shouldApplyRemotePrefs, PULL_OVERLAP_MS } from '../src/lib/syncCore'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const at = (iso: string) => vi.setSystemTime(new Date(iso))

/** A simulated device: its own module instances (store, sync engine) and its own storage. */
async function device(server: FakeServer, user: string) {
  vi.resetModules()
  const kvm = await import('../src/lib/kv')
  const mem = new kvm.MemoryStorage(); kvm.setStorageBackend(mem)
  const store = await import('../src/lib/store')
  const sync = await import('../src/lib/sync')
  sync.setSyncClient(fakeClient(server, user) as never)
  store.loadUser(user, { id: user, email: `${user}@example.test`, name: 'Test', createdAt: '2026-12-01T00:00:00Z' })
  const addTask = (title: string, id?: string) => store.tx('add', t => t.insert('tasks', { id, title } as never)) as unknown as { id: string; title: string }
  const editTask = (id: string, title: string) => store.tx('edit', t => t.update('tasks', id, { title } as never))
  const delTask = (id: string) => store.tx('del', t => t.remove('tasks', id))
  const tasks = () => store.getState().data.tasks as unknown as { id: string; title: string; updatedAt: string }[]
  return { store, sync, mem, addTask, editTask, delTask, tasks, setOnline: (v: boolean) => { server.online = v } }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); at('2026-12-20T10:00:00Z') })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('timestamp comparison (audit item 4)', () => {
  it('compares instants, not strings, across JS and Postgres formats', () => {
    // Same instant, different text: string comparison calls them different.
    expect('2026-12-20T10:00:00.120Z' === '2026-12-20T10:00:00.12+00:00').toBe(false)
    expect(toMs('2026-12-20T10:00:00.120Z')).toBe(toMs('2026-12-20T10:00:00.12+00:00'))
    // With a non-UTC offset, string order is simply wrong: 11:00+02:00 (09:00 UTC) is OLDER than 10:00Z.
    expect('2026-12-20T11:00:00+02:00' > '2026-12-20T10:00:00.000Z').toBe(true)
    expect(toMs('2026-12-20T11:00:00+02:00') < toMs('2026-12-20T10:00:00.000Z')).toBe(true)
    expect(pgTs(Date.parse('2026-12-20T10:00:00.120Z'))).toBe('2026-12-20T10:00:00.12+00:00')
  })
  it('a newer server row in Postgres format replaces an older local copy', () => {
    const local = [{ id: 'x', updatedAt: '2026-12-20T10:00:00.119Z', title: 'old' }]
    const { next } = mergeRows(local, [{ id: 'x', data: { title: 'new' }, deleted: false, updated_at: '2026-12-20T10:00:00.12+00:00' }], new Map())
    expect((next[0] as unknown as { title: string }).title).toBe('new')
  })
})

describe('merge rules (pure)', () => {
  const row = (id: string, updated: string, extra: object = {}) => ({ id, data: { title: id, ...extra }, deleted: false, updated_at: updated })
  it('a pending local edit beats an older server copy, and loses to a newer one', () => {
    const local = [{ id: 'x', updatedAt: '2026-12-20T10:05:00Z', title: 'mine' }]
    const pending = new Map([['x', { deleted: false, ts: '2026-12-20T10:05:00Z' }]])
    expect(mergeRows(local, [row('x', '2026-12-20T10:01:00Z')], pending).next).toBe(local)
    const r = mergeRows(local, [row('x', '2026-12-20T10:09:00Z', { title: 'theirs' })], pending)
    expect((r.next[0] as unknown as { title: string }).title).toBe('theirs')
    expect(r.superseded).toEqual(['x'])
  })
  it('a pending local delete is not undone by an older server copy (no resurrection, audit item 10)', () => {
    const pending = new Map([['x', { deleted: true, ts: '2026-12-20T10:05:00Z' }]])
    expect(mergeRows([], [row('x', '2026-12-20T10:01:00Z')], pending).next).toEqual([])
  })
  it('server tombstones remove the local copy', () => {
    const local = [{ id: 'x', updatedAt: '2026-12-20T10:00:00Z' }]
    expect(mergeRows(local, [{ id: 'x', data: null, deleted: true, updated_at: '2026-12-20T10:01:00Z' }], new Map()).next).toEqual([])
  })
  it('re-merging the same rows changes nothing (pull overlap is safe)', () => {
    const rows = [row('x', '2026-12-20T10:01:00Z')]
    const once = mergeRows([], rows, new Map()).next
    expect(mergeRows(once, rows, new Map()).next).toEqual(once)
  })
  it('pulls start 2 minutes before the cursor', () => {
    expect(toMs(pullStart('2026-12-20T10:10:00Z'))).toBe(toMs('2026-12-20T10:10:00Z') - PULL_OVERLAP_MS)
    expect(pullStart(undefined)).toBe('1970-01-01T00:00:00.000Z')
  })
  it('oversized records are held back instead of failing the whole batch', () => {
    const big = { id: 'big', updatedAt: '2026-12-20T10:00:00Z', body: 'x'.repeat(300_000) }
    const small = { id: 's', updatedAt: '2026-12-20T10:00:00Z' }
    const r = buildPushRows([{ id: 'big', deleted: false, ts: '' }, { id: 's', deleted: false, ts: '' }, { id: 'gone', deleted: true, ts: '2026-12-20T10:00:01Z' }], [big, small], A)
    expect(r.tooLarge).toEqual(['big'])
    expect(r.rows.map(x => [x.id, x.deleted])).toEqual([['s', false], ['gone', true]])
    expect(r.rows[1]).toMatchObject({ data: null, updated_at: '2026-12-20T10:00:01Z' })
  })
  it('settings: server is the truth unless a newer local change is waiting', () => {
    expect(shouldApplyRemotePrefs('2026-12-20T09:00:00+00:00', '2026-12-20T10:00:00Z', false)).toBe(true)
    expect(shouldApplyRemotePrefs('2026-12-20T09:00:00+00:00', '2026-12-20T10:00:00Z', true)).toBe(false)
    expect(shouldApplyRemotePrefs('2026-12-20T11:00:00+00:00', '2026-12-20T10:00:00Z', true)).toBe(true)
  })
})

describe('two devices, one account', () => {
  it('a task created on one device appears on the other', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    const t = phone.addTask('Buy milk')
    expect(await phone.sync.syncNow()).toBe(true)
    expect(phone.store.getState().outbox).toEqual([])
    const laptop = await device(server, A)
    expect(await laptop.sync.bootstrap()).toBe('ready')
    expect(laptop.tasks().map(x => x.title)).toEqual(['Buy milk'])
    expect(laptop.tasks()[0].id).toBe(t.id)
  })

  it('first sign-in on a new device downloads settings before onboarding; nothing is duplicated (audit item 1)', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    phone.store.setPrefs({ onboarded: true, theme: 'light' })
    phone.store.tx('onboard', t => { t.insert('projects', { name: 'Work' } as never) })
    await phone.sync.syncNow()

    const laptop = await device(server, A)
    expect(laptop.store.getState().prefs.onboarded).toBe(false) // defaults before download…
    expect(laptop.sync.getBootState().state).toBe('loading') // …but the app stays on "Loading your account"
    expect(await laptop.sync.bootstrap()).toBe('ready')
    expect(laptop.store.getState().prefs).toMatchObject({ onboarded: true, theme: 'light' })
    expect(laptop.store.getState().outbox).toEqual([]) // the new device uploaded nothing
    expect(server.rowsOf(A, 'projects')).toHaveLength(1)
    expect(server.prefs.get(A)?.prefs).toMatchObject({ onboarded: true, theme: 'light' })
  })

  it('a device that synced before opens immediately from its local copy', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    await phone.sync.syncNow()
    expect(phone.sync.hasSyncedBefore(A)).toBe(true)
    server.online = false
    expect(await phone.sync.bootstrap()).toBe('ready')
  })

  it('first sign-in while offline waits instead of showing an empty account', async () => {
    const server = new FakeServer()
    const laptop = await device(server, A)
    vi.stubGlobal('navigator', { onLine: false })
    expect(await laptop.sync.bootstrap()).toBe('offline')
    expect(laptop.sync.getBootState().message).toMatch(/internet/)
  })

  it('offline edits on both devices: the newest edit wins everywhere (audit item 2)', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    const t = phone.addTask('v1')
    await phone.sync.syncNow()
    const laptop = await device(server, A)
    await laptop.sync.bootstrap()

    at('2026-12-20T10:05:00Z'); phone.editTask(t.id, 'phone edit (older)')
    at('2026-12-20T10:10:00Z'); laptop.editTask(t.id, 'laptop edit (newer)')
    await laptop.sync.syncNow()
    // The phone was offline and uploads last. Before the fix, uploading last meant winning.
    await phone.sync.syncNow()
    expect(server.rowsOf(A, 'tasks')[0].data).toMatchObject({ title: 'laptop edit (newer)' })
    expect(phone.tasks()[0].title).toBe('laptop edit (newer)')
    expect(phone.store.getState().outbox).toEqual([])
    await laptop.sync.syncNow()
    expect(laptop.tasks()[0].title).toBe('laptop edit (newer)')
  })

  it('…and when the late device has the newer edit, it wins', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    const t = phone.addTask('v1')
    await phone.sync.syncNow()
    const laptop = await device(server, A)
    await laptop.sync.bootstrap()
    at('2026-12-20T10:05:00Z'); laptop.editTask(t.id, 'laptop (older)')
    at('2026-12-20T10:10:00Z'); phone.editTask(t.id, 'phone (newer)')
    await laptop.sync.syncNow()
    await phone.sync.syncNow()
    await laptop.sync.syncNow()
    expect(laptop.tasks()[0].title).toBe('phone (newer)')
    expect(phone.tasks()[0].title).toBe('phone (newer)')
  })

  it('deletes reach other devices', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    const t = phone.addTask('to delete')
    await phone.sync.syncNow()
    const laptop = await device(server, A)
    await laptop.sync.bootstrap()
    at('2026-12-20T10:01:00Z'); phone.delTask(t.id)
    await phone.sync.syncNow()
    expect(server.rowsOf(A, 'tasks')[0]).toMatchObject({ deleted: true, data: null })
    await laptop.sync.syncNow()
    expect(laptop.tasks()).toEqual([])
  })

  it('a delete made while a pull is in flight is not undone by that pull', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    const t = phone.addTask('x')
    await phone.sync.syncNow()
    at('2026-12-20T10:05:00Z'); phone.delTask(t.id)
    // The server still has the older, undeleted row; a pull delivers it before the delete is uploaded.
    phone.store.mergeRemote('tasks', server.select(A, 'tasks', '1970-01-01T00:00:00Z', 1000).data as never)
    expect(phone.tasks()).toEqual([])
    await phone.sync.syncNow()
    expect(server.rowsOf(A, 'tasks')[0].deleted).toBe(true)
  })

  it('rows that commit out of order are still picked up (audit item 3)', async () => {
    const server = new FakeServer()
    const laptop = await device(server, A)
    laptop.addTask('first'); await laptop.sync.syncNow()
    const cursor = JSON.parse(laptop.mem.getItem(`dayflow:${A}:sync`)!).tasks as string
    // Another device's row becomes visible now, stamped 30 s before the laptop's cursor.
    server.insertLate(A, 'tasks', 'cccccccc-0000-4000-8000-000000000003', { title: 'late commit', updatedAt: '2026-12-20T10:00:00Z' }, Date.parse(cursor) - 30_000)
    await laptop.sync.syncNow()
    expect(laptop.tasks().map(x => x.title).sort()).toEqual(['first', 'late commit'])
  })

  it('a device clock far in the future can’t win every later conflict (audit item 15)', async () => {
    const server = new FakeServer()
    const broken = await device(server, A)
    at('2027-12-20T10:00:00Z') // clock one year ahead
    const t = broken.addTask('from skewed clock')
    await broken.sync.syncNow()
    expect(server.rowsOf(A, 'tasks')[0].updated_at).toBeLessThanOrEqual(server.now + 5 * 60 * 1000)
    const good = await device(server, A)
    await good.sync.bootstrap()
    server.now += 10 * 60 * 1000
    at(new Date(server.now).toISOString()); good.editTask(t.id, 'later real edit')
    await good.sync.syncNow()
    expect(server.rowsOf(A, 'tasks')[0].data).toMatchObject({ title: 'later real edit' })
  })

  it('settings changed offline on an old device do not overwrite newer settings', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    phone.store.setPrefs({ onboarded: true }); await phone.sync.syncNow()
    const laptop = await device(server, A); await laptop.sync.bootstrap()
    at('2026-12-20T10:05:00Z'); laptop.store.setPrefs({ theme: 'light' }) // older, offline
    at('2026-12-20T10:10:00Z'); phone.store.setPrefs({ theme: 'dark', accent: 'blue' })
    await phone.sync.syncNow()
    await laptop.sync.syncNow()
    expect(server.prefs.get(A)?.prefs).toMatchObject({ theme: 'dark', accent: 'blue' })
    expect(laptop.store.getState().prefs).toMatchObject({ theme: 'dark', accent: 'blue' })
  })

  it('a renamed profile syncs with the settings timestamp (audit item 11)', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    await phone.sync.syncNow()
    at('2026-12-20T10:01:00Z'); phone.store.setProfile({ name: 'Ayaan' })
    await phone.sync.syncNow()
    expect(server.prefs.get(A)?.display_name).toBe('Ayaan')
    const laptop = await device(server, A); await laptop.sync.bootstrap()
    expect(laptop.store.getState().profile?.name).toBe('Ayaan')
  })
})

describe('reliability', () => {
  it('offline changes stay queued and upload when back online', async () => {
    const server = new FakeServer(); server.online = false
    const phone = await device(server, A)
    phone.addTask('offline 1'); phone.addTask('offline 2')
    expect(await phone.sync.syncNow()).toBe(false)
    expect(phone.store.getState().outbox).toHaveLength(2)
    expect(phone.sync.getSyncStatus().message).toMatch(/kept on this device/)
    server.online = true
    expect(await phone.sync.syncNow()).toBe(true)
    expect(phone.store.getState().outbox).toEqual([])
    expect(server.rowsOf(A, 'tasks')).toHaveLength(2)
  })

  it('a retry after a lost response creates no duplicates', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    phone.addTask('once')
    server.failNext = { message: 'TypeError: Failed to fetch', afterApply: true } // server saved it, reply lost
    expect(await phone.sync.syncNow()).toBe(false)
    expect(phone.store.getState().outbox).toHaveLength(1)
    expect(await phone.sync.syncNow()).toBe(true)
    expect(server.rowsOf(A, 'tasks')).toHaveLength(1)
  })

  it('an oversized item stays on the device with a clear message; everything else syncs', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    phone.addTask('normal')
    phone.store.tx('note', t => { t.insert('notes', { title: 'huge', body: 'x'.repeat(300_000) } as never) })
    expect(await phone.sync.syncNow()).toBe(true)
    expect(server.rowsOf(A, 'tasks')).toHaveLength(1)
    expect(server.rowsOf(A, 'notes')).toHaveLength(0)
    expect(phone.store.getState().outbox.map(o => o.col)).toEqual(['notes'])
    expect(phone.sync.getSyncStatus()).toMatchObject({ state: 'error', message: expect.stringMatching(/too large/) })
  })

  it('server errors keep local data and explain the problem', async () => {
    const server = new FakeServer()
    const phone = await device(server, A)
    phone.addTask('kept')
    server.failNext = { message: 'relation "public.tasks" does not exist' }
    expect(await phone.sync.syncNow()).toBe(false)
    expect(phone.tasks()).toHaveLength(1)
    expect(phone.sync.getSyncStatus().message).toMatch(/cloud_hardening\.sql/)
  })

  it('local data survives a reload (it is in device storage, not only memory)', async () => {
    const server = new FakeServer(); server.online = false
    const phone = await device(server, A)
    phone.addTask('persisted'); phone.store.flush()
    phone.store.unloadUser()
    phone.store.loadUser(A, { id: A, email: '', name: '', createdAt: '' })
    expect(phone.tasks().map(x => x.title)).toEqual(['persisted'])
    expect(phone.store.getState().outbox).toHaveLength(1)
  })
})

describe('account isolation', () => {
  it('a user never receives another user’s rows', async () => {
    const server = new FakeServer()
    const alice = await device(server, A)
    alice.addTask('alice private'); await alice.sync.syncNow()
    const bob = await device(server, B)
    await bob.sync.bootstrap()
    expect(bob.tasks()).toEqual([])
    bob.addTask('bob private'); await bob.sync.syncNow()
    await alice.sync.syncNow()
    expect(alice.tasks().map(x => x.title)).toEqual(['alice private'])
  })

  it('switching accounts on one device never mixes data or sync position', async () => {
    const server = new FakeServer()
    const d = await device(server, A)
    d.addTask('alice task'); await d.sync.syncNow(); d.store.flush()
    d.store.unloadUser()
    d.sync.setSyncClient(fakeClient(server, B) as never)
    d.store.loadUser(B, { id: B, email: '', name: '', createdAt: '' })
    expect(d.tasks()).toEqual([])
    expect(d.sync.hasSyncedBefore(B)).toBe(false)
    expect(await d.sync.bootstrap()).toBe('ready')
    expect(d.tasks()).toEqual([])
  })

  it('the server rejects writes into another user’s account', async () => {
    const server = new FakeServer()
    const alice = await device(server, A)
    const t = alice.addTask('alice'); await alice.sync.syncNow()
    const r = server.upsert(B, 'tasks', [{ id: t.id, user_id: B, data: { title: 'stolen' }, deleted: false, updated_at: '2026-12-20T11:00:00Z' }])
    expect(r.error?.message).toMatch(/row-level security/)
    expect(server.rowsOf(A, 'tasks')[0].data).toMatchObject({ title: 'alice' })
  })

  it('"remove data from this device" erases only that user’s local copy', async () => {
    const server = new FakeServer()
    const d = await device(server, A)
    d.addTask('a'); await d.sync.syncNow(); d.store.flush()
    d.mem.setItem(`dayflow:${B}:data`, '{"tasks":[]}')
    d.store.unloadUser(); d.store.wipeUserData(A)
    expect(d.mem.keys().filter(k => k.startsWith(`dayflow:${A}:`))).toEqual([])
    expect(d.mem.getItem(`dayflow:${B}:data`)).not.toBeNull()
    expect(server.rowsOf(A, 'tasks')).toHaveLength(1) // the cloud copy is untouched
  })
})
