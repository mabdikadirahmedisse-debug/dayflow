import { useSyncExternalStore } from 'react'
import { Task } from './types'
type UI = { taskId: string | null; quickAdd: Partial<Task> | null; palette: boolean; eventEdit: { id?: string; date?: string; time?: string } | null }
let ui: UI = { taskId: null, quickAdd: null, palette: false, eventEdit: null }
const subs = new Set<() => void>()
const set = (p: Partial<UI>) => { ui = { ...ui, ...p }; subs.forEach(f => f()) }
export const useUI = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => ui)
export const openTask = (id: string | null) => set({ taskId: id })
export const openQuickAdd = (defaults: Partial<Task> = {}) => set({ quickAdd: defaults })
export const closeQuickAdd = () => set({ quickAdd: null })
export const setPalette = (palette: boolean) => set({ palette })
export const openEvent = (e: UI['eventEdit']) => set({ eventEdit: e })
/** Drag-and-drop payload shared between views (HTML5 DnD). */
export let dragTaskId: string | null = null
export const setDragTask = (id: string | null) => { dragTaskId = id }
