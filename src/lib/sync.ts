import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { COLLECTIONS, CollectionName } from './types'
import { ackOutbox, getState, mergeRemote, mergeRemotePrefs, takeOutbox, subscribe } from './store'

export type SyncStatus = { state: 'local' | 'offline' | 'syncing' | 'synced' | 'error'; message: string; pending: number; lastSync: string | null }
let status: SyncStatus = { state: supabase ? 'syncing' : 'local', message: '', pending: 0, lastSync: null }
const subs = new Set<() => void>()
const setStatus = (p: Partial<SyncStatus>) => { status = { ...status, ...p, pending: getState().outbox.length }; subs.forEach(f => f()) }
export function useSyncStatus() {
  const [, f] = useState(0)
  useEffect(() => { const g = () => f(x => x + 1); subs.add(g); const u = subscribe(g); return () => { subs.delete(g); u() } }, [])
  return { ...status, pending: getState().outbox.length }
}
const TABLE: Record<CollectionName, string> = {
  tasks: 'tasks', projects: 'projects', folders: 'project_folders', sections: 'project_sections', labels: 'labels', filters: 'saved_filters',
  completions: 'task_completions', events: 'events', habits: 'habits', habitLogs: 'habit_completions', noteFolders: 'note_folders', notes: 'notes',
  categories: 'budget_categories', transactions: 'finance_transactions', budgets: 'budgets', savingsGoals: 'savings_goals', goals: 'goals', notifications: 'notifications',
}
let running = false, again = false
const cursorKey = () => `dayflow:${getState().userId}:sync`

function explain(msg: string) {
  if (/quota|limit|exceed|too many|429|402/i.test(msg)) return 'The free cloud tier limit was reached. Your data is safe on this device and will sync once the limit resets. Nothing is charged.'
  if (/relation .* does not exist|schema cache/i.test(msg)) return 'The cloud database tables are missing. Run supabase/schema.sql in your Supabase project.'
  return msg
}

export async function syncNow() {
  if (!supabase || !getState().userId) return
  if (!navigator.onLine) { setStatus({ state: 'offline', message: 'Offline — changes are queued and will sync when you reconnect.' }); return }
  if (running) { again = true; return }
  running = true; setStatus({ state: 'syncing', message: '' })
  try {
    const uidv = getState().userId!
    // PUSH: idempotent upserts keyed by client UUID (no duplicates on retry)
    const out = takeOutbox().slice(0, 500)
    const byCol: Record<string, typeof out> = {}
    for (const o of out) (byCol[o.col] ??= []).push(o)
    for (const [col, items] of Object.entries(byCol)) {
      if (col === 'prefs') {
        const s = getState()
        const { error } = await supabase.from('preferences').upsert({ user_id: uidv, prefs: s.prefs, display_name: s.profile?.name ?? '', updated_at: s.prefsUpdatedAt || new Date().toISOString() })
        if (error) throw new Error(error.message)
      } else {
        const data = getState().data[col as CollectionName] as unknown as { id: string; updatedAt: string }[]
        const rows = items.map(o => { const rec = data.find(d => d.id === o.id); return { id: o.id, user_id: uidv, data: o.deleted || !rec ? null : rec, deleted: o.deleted || !rec, updated_at: rec?.updatedAt ?? o.ts } })
        const { error } = await supabase.from(TABLE[col as CollectionName]).upsert(rows, { onConflict: 'id' })
        if (error) throw new Error(error.message)
      }
      ackOutbox(items)
    }
    // PULL: rows changed on the server since our cursor (server-side synced_at, immune to client clock skew)
    const cur: Record<string, string> = JSON.parse(localStorage.getItem(cursorKey()) ?? '{}')
    for (const col of COLLECTIONS) {
      let from = cur[col] ?? '1970-01-01T00:00:00Z'
      for (let page = 0; page < 50; page++) {
        const { data, error } = await supabase.from(TABLE[col]).select('id,data,deleted,updated_at,synced_at').gt('synced_at', from).order('synced_at').limit(1000)
        if (error) throw new Error(error.message)
        if (!data?.length) break
        mergeRemote(col, data as never); from = data[data.length - 1].synced_at as string
        if (data.length < 1000) break
      }
      cur[col] = from
    }
    const { data: pr } = await supabase.from('preferences').select('prefs,display_name,updated_at').eq('user_id', uidv).maybeSingle()
    if (pr) mergeRemotePrefs(pr.prefs, pr.display_name, pr.updated_at)
    localStorage.setItem(cursorKey(), JSON.stringify(cur))
    setStatus({ state: 'synced', message: '', lastSync: new Date().toISOString() })
  } catch (e) {
    setStatus({ state: navigator.onLine ? 'error' : 'offline', message: explain((e as Error).message) })
  } finally {
    running = false; if (again) { again = false; setTimeout(syncNow, 200) }
  }
}

/** Starts background sync: on load, on reconnect, on focus, shortly after edits, and every 30 s. */
export function startSync() {
  if (!supabase) { setStatus({ state: 'local', message: 'Local mode — data is stored in this browser only.' }); return () => {} }
  let t: ReturnType<typeof setTimeout> | null = null
  let lastLen = getState().outbox.length
  const unsub = subscribe(() => { const n = getState().outbox.length; if (n > lastLen) { if (t) clearTimeout(t); t = setTimeout(syncNow, 1200) } lastLen = n })
  const on = () => syncNow(), off = () => setStatus({ state: 'offline', message: 'Offline — changes are queued and will sync when you reconnect.' })
  window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('focus', on)
  const iv = setInterval(syncNow, 30000)
  // realtime: pull immediately when another device writes
  const ch = supabase.channel('dayflow-' + getState().userId)
  for (const col of COLLECTIONS) ch.on('postgres_changes' as never, { event: '*', schema: 'public', table: TABLE[col] } as never, () => { if (t) clearTimeout(t); t = setTimeout(syncNow, 400) })
  ch.subscribe()
  syncNow()
  return () => { unsub(); window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('focus', on); clearInterval(iv); supabase?.removeChannel(ch) }
}
