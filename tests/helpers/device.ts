import { vi } from 'vitest'
import { FakeServer, fakeClient } from './fakeSupabase'

/** A simulated device (or browser tab): its own module instances and its own storage. */
export async function device(server: FakeServer, user: string) {
  vi.resetModules()
  const kvm = await import('../../src/lib/kv')
  const mem = new kvm.MemoryStorage(); kvm.setStorageBackend(mem)
  const store = await import('../../src/lib/store')
  const sync = await import('../../src/lib/sync')
  const actions = await import('../../src/lib/actions')
  sync.setSyncClient(fakeClient(server, user) as never)
  store.loadUser(user, { id: user, email: `${user}@example.test`, name: 'Test', createdAt: '2026-12-01T00:00:00Z' })
  const addTask = (title: string, extra: object = {}) => store.tx('add', t => t.insert('tasks', { title, ...extra } as never)) as unknown as { id: string; title: string }
  const tasks = () => store.getState().data.tasks as unknown as { id: string; title: string; updatedAt: string; projectId?: string }[]
  return { store, sync, actions, mem, addTask, tasks }
}
