import { useSyncExternalStore, useRef } from 'react'
import { COLLECTIONS, CollectionMap, CollectionName, DataState, Prefs, Profile } from './types'
import { nowISO, uid } from './util'
import { kv } from './kv'
import { mergeRows, PendingInfo, shouldApplyRemotePrefs, toISO, toMs, mergeOutboxes, mergeTabData } from './syncCore'

/**
 * Local-first store. Every mutation:
 *  1. updates memory synchronously (instant UI),
 *  2. is persisted to localStorage (survives refresh / offline),
 *  3. is appended to an outbox that the sync engine pushes to the cloud when configured & online.
 * Records use client-generated UUIDs and are pushed as idempotent upserts, so retries never create duplicates.
 */
export interface OutboxItem { col: CollectionName | 'prefs'; id: string; deleted: boolean; ts: string }
export interface Change { col: CollectionName; id: string; before: unknown | null; after: unknown | null }
/** Called for every labelled change set (and every undo). Returns records to store alongside it
 *  (the activity log) — those never enter the undo stack themselves. */
export type Recorder = (label: string, changes: Change[], kind: 'do' | 'undo') => { col: CollectionName; record: { id: string } }[]
let recorder: Recorder | null = null
export function setRecorder(r: Recorder | null) { recorder = r }

export const defaultPrefs = (): Prefs => ({
  theme: 'dark', accent: 'ivory', language: 'en', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  dateFormat: 'MDY', weekStart: 1, workStart: '09:00', workEnd: '17:00', workDays: [1, 2, 3, 4, 5],
  widgets: (['quickadd', 'today', 'overdue', 'upcoming', 'calendar', 'projects', 'habits', 'goals', 'finance', 'summary'] as const).map(id => ({ id, visible: true })),
  notify: { browser: false, tasks: true, events: true, habits: true }, privacy: { hideAmounts: false }, baseCurrency: 'USD',
  goalsText: [], categoriesText: [], onboarded: false,
})
const emptyData = (): DataState => Object.fromEntries(COLLECTIONS.map(c => [c, []])) as unknown as DataState

interface State { userId: string | null; data: DataState; prefs: Prefs; profile: Profile | null; outbox: OutboxItem[]; loaded: boolean; prefsUpdatedAt: string }
let state: State = { userId: null, data: emptyData(), prefs: defaultPrefs(), profile: null, outbox: [], loaded: false, prefsUpdatedAt: '' }
const listeners = new Set<() => void>()
interface UndoEntry { id: number; label: string; changes: Change[] }
const undoStack: UndoEntry[] = []
let undoSeq = 0
const emit = () => listeners.forEach(l => l())
const key = (k: string) => `dayflow:${state.userId}:${k}`

let saveTimer: ReturnType<typeof setTimeout> | null = null
function persist() {
  if (!state.userId) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 120)
}
export function flush() {
  if (!state.userId) return
  try {
    kv.set(key('data'), JSON.stringify(state.data))
    kv.set(key('prefs'), JSON.stringify({ prefs: state.prefs, updatedAt: state.prefsUpdatedAt }))
    kv.set(key('outbox'), JSON.stringify(state.outbox))
    if (state.profile) kv.set(key('profile'), JSON.stringify(state.profile))
    storageError = null
  } catch (e) {
    storageError = 'This browser refused to save more data (storage full). Recent changes are kept in memory only. Export your data or free space.'
    console.error(e)
  }
  emit()
}
export let storageError: string | null = null
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => { if (saveTimer) { clearTimeout(saveTimer); flush() } })

export function loadUser(userId: string, profile: Profile) {
  state = { ...state, userId }
  const read = <T,>(k: string, d: T): T => { try { const v = kv.get(key(k)); return v ? JSON.parse(v) as T : d } catch { return d } }
  const data = { ...emptyData(), ...read<Partial<DataState>>('data', {}) } as DataState
  const p = read<{ prefs: Prefs; updatedAt: string } | null>('prefs', null)
  state = { userId, data, prefs: { ...defaultPrefs(), ...(p?.prefs ?? {}) }, prefsUpdatedAt: p?.updatedAt ?? '', profile: read('profile', profile) ?? profile, outbox: read('outbox', []), loaded: true }
  if (!state.profile?.email) state.profile = profile
  undoStack.length = 0; emit()
}
export function unloadUser() { if (saveTimer) { clearTimeout(saveTimer); flush() } state = { userId: null, data: emptyData(), prefs: defaultPrefs(), profile: null, outbox: [], loaded: false, prefsUpdatedAt: '' }; emit() }
/** Removes everything this device stores for a user (used by account deletion and "sign out and remove data"). */
export function wipeUserData(userId: string) { for (const k of ['data', 'prefs', 'outbox', 'profile', 'sync', 'fired', 'failed']) kv.remove(`dayflow:${userId}:${k}`) }

// Cross-tab sync on the same device
if (typeof window !== 'undefined') window.addEventListener('storage', e => {
  if (!state.userId || !e.key?.startsWith(`dayflow:${state.userId}:`)) return
  try { applyOtherTab(e.key.slice(`dayflow:${state.userId}:`.length), e.newValue) } catch (err) { console.error(err) }
})

/** Another tab of the same account saved data. Merge it without losing this tab's unsaved work. */
export function applyOtherTab(k: string, value: string | null) {
  if (!state.userId || !value) return
  if (k === 'outbox') { state = { ...state, outbox: mergeOutboxes(state.outbox, JSON.parse(value) as OutboxItem[]) }; emit() }
  if (k === 'data') {
    const theirs = { ...emptyData(), ...JSON.parse(value) } as DataState
    state = { ...state, data: mergeTabData(state.data as never, theirs as never, state.outbox.filter(o => o.col !== 'prefs')) as unknown as DataState }; emit()
  }
  if (k === 'prefs') {
    const p = JSON.parse(value) as { prefs: Prefs; updatedAt: string }
    const minePending = state.outbox.some(o => o.col === 'prefs')
    if (!minePending || toMs(p.updatedAt) > toMs(state.prefsUpdatedAt)) { state = { ...state, prefs: { ...defaultPrefs(), ...p.prefs }, prefsUpdatedAt: p.updatedAt }; emit() }
  }
}
export const getState = () => state
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export function useStore<T>(sel: (s: State) => T): T {
  // Cache per (state, selector): selectors may close over props (e.g. a task id), so a new
  // selector must be re-evaluated even when the store itself has not changed.
  // Selectors must return existing references (fields, .find results) to keep snapshots stable.
  const last = useRef<{ s: State; sel: (s: State) => T; v: T } | null>(null)
  return useSyncExternalStore(subscribe, () => {
    if (last.current && last.current.s === state && last.current.sel === sel) return last.current.v
    const v = sel(state); last.current = { s: state, sel, v }; return v
  })
}
export const useData = <K extends CollectionName>(c: K) => useStore(s => s.data[c]) as CollectionMap[K][]
export const usePrefs = () => useStore(s => s.prefs)

function applyChanges(changes: Change[], record = true, label = '', kind: 'do' | 'undo' = 'do') {
  const data = { ...state.data } as Record<CollectionName, { id: string }[]>
  const touched = new Set<CollectionName>()
  const put = (col: CollectionName, id: string, after: { id: string } | null) => {
    if (!touched.has(col)) { data[col] = [...data[col]]; touched.add(col) }
    const arr = data[col]; const i = arr.findIndex(x => x.id === id)
    if (after) { if (i >= 0) arr[i] = after; else arr.push(after) }
    else if (i >= 0) arr.splice(i, 1)
  }
  for (const ch of changes) put(ch.col, ch.id, ch.after as { id: string } | null)
  let extra: { col: CollectionName; record: { id: string } }[] = []
  if (recorder && label) { try { extra = recorder(label, changes, kind) } catch (e) { console.error(e) } }
  for (const x of extra) put(x.col, x.record.id, x.record)
  const ts = nowISO()
  const all = [...changes.map(c => ({ col: c.col, id: c.id, deleted: !c.after })), ...extra.map(x => ({ col: x.col, id: x.record.id, deleted: false }))]
  const outbox = [...state.outbox.filter(o => !all.some(c => c.col === o.col && c.id === o.id)), ...all.map(c => ({ ...c, ts }))]
  state = { ...state, data: data as unknown as DataState, outbox }
  if (record && label) { undoStack.push({ id: ++undoSeq, label, changes }); if (undoStack.length > 50) undoStack.shift() }
  persist(); emit()
}

/** Applies changes without an undo entry or activity record (housekeeping such as pruning history). */
export function commitQuiet(changes: Change[]) { if (changes.length) applyChanges(changes, false, '') }

/** Batch API: collect several mutations into one undoable unit. */
export class Tx {
  changes: Change[] = []
  private find<K extends CollectionName>(col: K, id: string): CollectionMap[K] | undefined {
    const pending = [...this.changes].reverse().find(c => c.col === col && c.id === id)
    if (pending) return (pending.after ?? undefined) as CollectionMap[K] | undefined
    return (state.data[col] as CollectionMap[K][]).find(x => x.id === id)
  }
  get<K extends CollectionName>(col: K, id: string) { return this.find(col, id) }
  insert<K extends CollectionName>(col: K, item: Omit<CollectionMap[K], 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): CollectionMap[K] {
    const ts = nowISO(); const full = { ...item, id: item.id ?? uid(), createdAt: ts, updatedAt: ts } as CollectionMap[K]
    this.changes.push({ col, id: full.id, before: this.find(col, full.id) ?? null, after: full }); return full
  }
  update<K extends CollectionName>(col: K, id: string, patch: Partial<CollectionMap[K]>): CollectionMap[K] | undefined {
    const cur = this.find(col, id); if (!cur) return
    const next = { ...cur, ...patch, updatedAt: nowISO() }; this.changes.push({ col, id, before: cur, after: next }); return next
  }
  remove<K extends CollectionName>(col: K, id: string) {
    const cur = this.find(col, id); if (!cur) return; this.changes.push({ col, id, before: cur, after: null })
  }
}
export function tx<R>(label: string, fn: (t: Tx) => R): R {
  const t = new Tx(); const r = fn(t)
  // collapse multiple changes to the same record (keep first before, last after)
  const merged = new Map<string, Change>()
  for (const c of t.changes) { const k = c.col + ':' + c.id; const prev = merged.get(k); merged.set(k, prev ? { ...c, before: prev.before } : c) }
  if (merged.size) applyChanges([...merged.values()], true, label)
  return r
}
/** Id of the most recent undoable action (a toast keeps it, so its Undo button undoes exactly that action). */
export const lastUndoId = () => undoStack.length ? undoStack[undoStack.length - 1].id : null
/** Deep equality that ignores key order (the server's jsonb storage reorders keys). */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a as object).filter(k => (a as Record<string, unknown>)[k] !== undefined), kb = Object.keys(b as object).filter(k => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every(k => sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}
const sameVersion = (cur: unknown, after: unknown) => after ? !!cur && sameData(cur, after) : !cur
/**
 * Undoes one action: the latest, or the one with the given id. Refuses (and changes nothing) when any
 * affected record was changed afterwards — by a later action, another tab or another device — so an
 * undo can never overwrite newer work.
 */
export function undoAction(id?: number | null): { ok: true; label: string } | { ok: false; reason: string } {
  const i = id == null ? undoStack.length - 1 : undoStack.findIndex(u => u.id === id)
  if (i < 0) return { ok: false, reason: 'Nothing to undo' }
  const u = undoStack[i]
  const byCol = (col: CollectionName) => state.data[col] as unknown as { id: string; updatedAt?: string }[]
  if (u.changes.some(c => !sameVersion(byCol(c.col).find(x => x.id === c.id), c.after)))
    return { ok: false, reason: `Can't undo “${u.label}”: it was changed again afterwards` }
  undoStack.splice(i, 1)
  const reverted = u.changes.map(c => ({ col: c.col, id: c.id, before: c.after, after: c.before ? { ...(c.before as object), updatedAt: nowISO() } : null, was: c.before }))
  // Earlier actions that left these records in their pre-undo state now point at the restored copies,
  // so undoing several actions in a row keeps working.
  for (const e of undoStack) for (const c of e.changes) {
    const r = reverted.find(x => x.col === c.col && x.id === c.id)
    if (r && r.after && sameData(c.after, r.was)) c.after = r.after
  }
  applyChanges(reverted.map(({ was: _w, ...c }) => c).reverse(), false, u.label, 'undo')
  return { ok: true, label: u.label }
}
export function undo(): string | null { const r = undoAction(); return r.ok ? r.label : null }
export const canUndo = () => undoStack.length > 0

export function setPrefs(patch: Partial<Prefs>) {
  state = { ...state, prefs: { ...state.prefs, ...patch }, prefsUpdatedAt: nowISO(), outbox: [...state.outbox.filter(o => o.col !== 'prefs'), { col: 'prefs', id: 'prefs', deleted: false, ts: nowISO() }] }
  persist(); emit()
}
// The profile name is stored with the settings row, so it shares the settings timestamp (newest wins).
export function setProfile(patch: Partial<Profile>) { if (!state.profile) return; state = { ...state, profile: { ...state.profile, ...patch }, prefsUpdatedAt: nowISO(), outbox: [...state.outbox.filter(o => o.col !== 'prefs'), { col: 'prefs', id: 'prefs', deleted: false, ts: nowISO() }] }; persist(); emit() }

// ---- Sync-engine hooks (used by sync.ts) ----
export function takeOutbox(): OutboxItem[] { return state.outbox }
/** Adds items to the upload queue (used to retry changes the server refused earlier). */
export function enqueue(items: OutboxItem[]) {
  if (!items.length) return
  state = { ...state, outbox: [...state.outbox.filter(o => !items.some(i => i.col === o.col && i.id === o.id)), ...items] }; persist(); emit()
}
export function ackOutbox(items: OutboxItem[]) {
  state = { ...state, outbox: state.outbox.filter(o => !items.some(i => i.col === o.col && i.id === o.id && i.ts === o.ts)) }; persist(); emit()
}
/** Merge server rows into a collection. Rules (newest edit wins, no resurrection of pending
 *  deletes, pending local edits kept unless the server is newer) live in syncCore.mergeRows. */
export function mergeRemote(col: CollectionName, rows: { id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }[]) {
  if (!rows.length) return
  const pending = new Map<string, PendingInfo>(state.outbox.filter(o => o.col === col).map(o => [o.id, { deleted: o.deleted, ts: o.ts }]))
  const cur = state.data[col] as unknown as { id: string; updatedAt: string }[]
  const { next, superseded } = mergeRows(cur, rows, pending)
  if (next === cur && !superseded.length) return
  const lost = new Set(superseded)
  state = { ...state, data: { ...state.data, [col]: next }, outbox: lost.size ? state.outbox.filter(o => !(o.col === col && lost.has(o.id))) : state.outbox }
  persist(); emit()
}
export function mergeRemotePrefs(prefs: Prefs | null, profileName: string | null, updatedAt: string) {
  if (!prefs) return
  const pending = state.outbox.some(o => o.col === 'prefs')
  if (!shouldApplyRemotePrefs(updatedAt, state.prefsUpdatedAt, pending)) return
  state = {
    ...state,
    prefs: { ...defaultPrefs(), ...prefs },
    prefsUpdatedAt: toISO(updatedAt),
    profile: state.profile && profileName ? { ...state.profile, name: profileName } : state.profile,
    outbox: pending ? state.outbox.filter(o => o.col !== 'prefs') : state.outbox,
  }
  persist(); emit()
}
