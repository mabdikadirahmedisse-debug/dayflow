/**
 * Key-value storage used by the data store, sync engine and auth (localStorage in the browser).
 * Tests swap in an in-memory backend so two simulated devices never share storage.
 */
type Backend = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
/** In-memory Storage-compatible backend (tests; also the fallback when the browser refuses storage). */
export class MemoryStorage implements Backend {
  private m = new Map<string, string>()
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
  keys() { return [...this.m.keys()] }
}
let backend: Backend | null = browserStorage()
/** localStorage, or null when there is none. When the browser refuses access outright (a sandboxed
 *  frame without storage), data is kept in memory for this visit instead of crashing the app. */
function browserStorage(): Backend | null {
  try {
    if (typeof localStorage === 'undefined') return null
    localStorage.getItem('dayflow:probe')
    return localStorage
  } catch { return new MemoryStorage() }
}
export const storageIsTemporary = () => backend instanceof MemoryStorage
export function setStorageBackend(b: Backend) { backend = b }
export const kv = {
  get: (k: string): string | null => backend?.getItem(k) ?? null,
  set: (k: string, v: string) => { backend?.setItem(k, v) },
  remove: (k: string) => { backend?.removeItem(k) },
}
