import { useSyncExternalStore } from 'react'

/**
 * Multi-select for tasks, shared by every task list. Selection order on screen is read from the DOM
 * (rows carry data-task-id), so Shift-click range selection matches exactly what the user sees in
 * any view, sort or grouping.
 */
export interface SelectionState { ids: ReadonlySet<string>; active: boolean }
let snap: SelectionState = { ids: new Set(), active: false }
let selected: ReadonlySet<string> = snap.ids
let anchor: string | null = null
const subs = new Set<() => void>()
const emit = (ids: ReadonlySet<string>, active: boolean) => { selected = ids; snap = { ids, active }; subs.forEach(f => f()) }
const set = (next: Set<string>) => emit(next, true)

/** Selection mode is on while tasks are selected, or after "Select" was chosen (even with none picked yet). */
export const useSelection = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => snap)
export const getSelection = () => snap
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
/** Per-row view of the selection: a row re-renders only when its own state (or the mode) changes. */
export function useRowSelection(id: string): { selected: boolean; selecting: boolean } {
  const k = useSyncExternalStore(subscribe, () => (snap.active ? 2 : 0) + (snap.ids.has(id) ? 1 : 0))
  return { selected: (k & 1) === 1, selecting: (k & 2) === 2 }
}
export const isSelecting = () => snap.active
export function startSelecting() { if (!snap.active) emit(selected, true) }

export function toggleSelect(id: string) {
  const n = new Set(selected); if (n.has(id)) n.delete(id); else n.add(id)
  anchor = id; set(n)
}
export function selectOnly(ids: Iterable<string>) { const n = new Set(ids); anchor = null; set(n) }
export function clearSelection() { if (snap.active || selected.size) { anchor = null; emit(new Set(), false) } }
/** Drops ids that no longer exist (e.g. deleted on another device). */
export function pruneSelection(exists: (id: string) => boolean) {
  const n = new Set([...selected].filter(exists)); if (n.size !== selected.size) emit(n, snap.active)
}

/** Ids of the task rows currently on screen, in display order. */
export function visibleTaskIds(root: ParentNode = typeof document !== 'undefined' ? document : (null as never)): string[] {
  if (!root) return []
  const ids = [...root.querySelectorAll<HTMLElement>('[data-task-id]')].map(el => el.dataset.taskId!).filter(Boolean)
  return [...new Set(ids)]
}
/** Shift-click: selects every visible row between the last clicked row and this one. */
export function selectRange(id: string, order = visibleTaskIds()) {
  const a = anchor ? order.indexOf(anchor) : -1, b = order.indexOf(id)
  if (a < 0 || b < 0) { toggleSelect(id); return }
  const n = new Set(selected); for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(x)
  set(n)
}
export function selectAllVisible() { selectOnly(visibleTaskIds()) }
