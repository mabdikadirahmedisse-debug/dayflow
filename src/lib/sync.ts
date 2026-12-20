import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { COLLECTIONS, CollectionName } from './types'
import { kv } from './kv'
import { ackOutbox, getState, mergeRemote, mergeRemotePrefs, takeOutbox, subscribe, OutboxItem } from './store'
import { buildPushRows, maxTs, pullStart } from './syncCore'

/**
 * Cloud sync (Supabase). Local-first: every change is saved on the device and queued in an outbox.
 *  PUSH  idempotent upserts keyed by client UUIDs (retries never duplicate). The database ignores
 *        writes older than what it has (newest edit wins) and keeps deletes as tombstones.
 *  PULL  rows whose server-set synced_at is after this device's cursor, re-reading a 2-minute
 *        overlap so rows committed out of order are never skipped. Merging is idempotent.
 *  FIRST SIGN-IN ON A DEVICE  nothing is shown or created until the account's data has been
 *        downloaded once (see bootstrap), so a new phone can't duplicate projects or reset settings.
 */
export type SyncStatus = { state: 'local' | 'offline' | 'syncing' | 'synced' | 'error'; message: string; pending: number; lastSync: string | null }
export type BootState = 'ready' | 'loading' | 'offline' | 'error'

let client: SupabaseClient | null = supabase
/** Tests inject a fake Supabase client. */
export function setSyncClient(c: SupabaseClient | null) { client = c }

let status: SyncStatus = { state: client ? 'syncing' : 'local', message: '', pending: 0, lastSync: null }
let boot: { state: BootState; message: string } = { state: 'loading', message: '' }
const subs = new Set<() => void>()
const notify = () => subs.forEach(f => f())
const setStatus = (p: Partial<SyncStatus>) => { status = { ...status, ...p, pending: getState().outbox.length }; notify() }
const setBoot = (state: BootState, message = '') => { boot = { state, message }; notify() }
export const getSyncStatus = () => ({ ...status, pending: getState().outbox.length })
export const getBootState = () => boot

function useSubscribed<T>(get: () => T): T {
  const [, f] = useState(0)
  useEffect(() => { const g = () => f(x => x + 1); subs.add(g); const u = subscribe(g); return () => { subs.delete(g); u() } }, [])
  return get()
}
export const useSyncStatus = () => useSubscribed(getSyncStatus)
export const useBootState = () => useSubscribed(getBootState)

export const TABLE: Record<CollectionName, string> = {
  tasks: 'tasks', projects: 'projects', folders: 'project_folders', sections: 'project_sections', labels: 'labels', filters: 'saved_filters',
  completions: 'task_completions', events: 'events', habits: 'habits', habitLogs: 'habit_completions', noteFolders: 'note_folders', notes: 'notes',
  categories: 'budget_categories', transactions: 'finance_transactions', budgets: 'budgets', savingsGoals: 'savings_goals', goals: 'goals', notifications: 'notifications',
}
const PAGE = 1000
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false
const cursorKey = (uid: string) => `dayflow:${uid}:sync`
/** True once this device has completed a full download for the user. */
export const hasSyncedBefore = (uid: string) => kv.get(cursorKey(uid)) !== null

export function explainSyncError(msg: string): string {
  if (/quota|exceed|too many|429|402/i.test(msg)) return 'The free cloud tier limit was reached. Your data is safe on this device and will sync once the limit resets. Nothing is charged.'
  if (/relation .* does not exist|schema cache|could not find the table/i.test(msg)) return 'The cloud database is not set up yet. Run supabase/migrations/20261220000000_cloud_hardening.sql in your Supabase project.'
  if (/row-level security|permission denied/i.test(msg)) return 'The cloud refused this change for your account (access rules). Your data is kept on this device. Try signing out and in again.'
  if (/jwt|token|session/i.test(msg)) return 'Your session expired. Sign in again to resume syncing. Changes are kept on this device.'
  if (/fetch|network|failed to fetch|load failed/i.test(msg)) return 'Can’t reach the cloud right now. Changes are kept on this device and will sync automatically.'
  return msg
}

let running: Promise<boolean> | null = null, again = false

/** One push + pull cycle. Resolves true when it completed. Safe to call any time; calls made while
 *  a cycle is running share it and schedule one more cycle afterwards. */
export function syncNow(): Promise<boolean> {
  if (!client || !getState().userId) return Promise.resolve(false)
  if (!online()) { setStatus({ state: 'offline', message: 'Offline — changes are saved on this device and will sync when you reconnect.' }); return Promise.resolve(false) }
  if (running) { again = true; return running }
  running = cycle(client).finally(() => {
    running = null
    if (again) { again = false; setTimeout(() => { void syncNow() }, 200) }
  })
  return running
}

async function cycle(db: SupabaseClient): Promise<boolean> {
  const uid = getState().userId!
  setStatus({ state: 'syncing', message: '' })
  try {
    // PUSH
    let held = 0
    const out = takeOutbox().slice(0, 500)
    const byCol = new Map<string, OutboxItem[]>()
    for (const o of out) byCol.set(o.col, [...(byCol.get(o.col) ?? []), o])
    for (const [col, items] of byCol) {
      if (getState().userId !== uid) return false // signed out / switched account mid-cycle
      if (col === 'prefs') {
        const s = getState()
        const { error } = await db.from('preferences').upsert({ user_id: uid, prefs: s.prefs, display_name: s.profile?.name ?? '', updated_at: s.prefsUpdatedAt || new Date().toISOString() }, { onConflict: 'user_id' })
        if (error) throw new Error(error.message)
        ackOutbox(items)
        continue
      }
      const records = getState().data[col as CollectionName] as unknown as { id: string; updatedAt: string }[]
      const { rows, tooLarge } = buildPushRows(items, records, uid)
      held += tooLarge.length
      if (rows.length) {
        const { error } = await db.from(TABLE[col as CollectionName]).upsert(rows, { onConflict: 'id' })
        if (error) throw new Error(error.message)
      }
      const sent = new Set(rows.map(r => r.id))
      ackOutbox(items.filter(i => sent.has(i.id)))
    }
    // PULL
    const cur: Record<string, string> = JSON.parse(kv.get(cursorKey(uid)) ?? '{}')
    for (const col of COLLECTIONS) {
      let from = pullStart(cur[col])
      for (let page = 0; page < 100; page++) {
        const { data, error } = await db.from(TABLE[col]).select('id,data,deleted,updated_at,synced_at').gt('synced_at', from).order('synced_at').limit(PAGE)
        if (error) throw new Error(error.message)
        if (getState().userId !== uid) return false
        if (!data?.length) break
        mergeRemote(col, data as never)
        from = data[data.length - 1].synced_at as string
        cur[col] = maxTs(cur[col], from)
        if (data.length < PAGE) break
      }
    }
    const { data: pr, error: prErr } = await db.from('preferences').select('prefs,display_name,updated_at').eq('user_id', uid).maybeSingle()
    if (prErr) throw new Error(prErr.message)
    if (getState().userId !== uid) return false
    if (pr) mergeRemotePrefs(pr.prefs, pr.display_name, pr.updated_at)
    kv.set(cursorKey(uid), JSON.stringify(cur))
    setStatus(held
      ? { state: 'error', message: `${held} item${held === 1 ? ' is' : 's are'} too large to sync (over 256 KB). ${held === 1 ? 'It stays' : 'They stay'} on this device — shorten ${held === 1 ? 'it' : 'them'} to sync.`, lastSync: new Date().toISOString() }
      : { state: 'synced', message: '', lastSync: new Date().toISOString() })
    return true
  } catch (e) {
    setStatus({ state: online() ? 'error' : 'offline', message: explainSyncError((e as Error).message) })
    return false
  }
}

/**
 * Runs once per sign-in. If this device has never downloaded the account, nothing else (onboarding,
 * dashboard, writes) happens until that download completes. Devices that synced before open at once
 * from their local copy and sync in the background.
 */
export async function bootstrap(): Promise<BootState> {
  const uid = getState().userId
  if (!client || !uid) { setBoot('ready'); return 'ready' }
  if (hasSyncedBefore(uid)) { setBoot('ready'); void syncNow(); return 'ready' }
  setBoot('loading')
  if (!online()) { setBoot('offline', 'Connect to the internet to load your account on this device for the first time.'); return 'offline' }
  const ok = await syncNow()
  if (getState().userId !== uid) return boot.state
  if (ok && hasSyncedBefore(uid)) { setBoot('ready'); return 'ready' }
  const st: BootState = online() ? 'error' : 'offline'
  setBoot(st, status.message || 'Your account could not be loaded. Check your connection and try again.')
  return st
}

let stopCurrent: (() => void) | null = null
/** Starts background sync for the signed-in user (cloud mode): first download, then on reconnect,
 *  focus, shortly after edits, on realtime changes from other devices, and every 30 s. */
export function startSync(): () => void {
  stopSync()
  const uid = getState().userId
  if (!client || !uid) { setStatus({ state: 'local', message: 'Development mode — data is stored in this browser only.' }); setBoot('ready'); return () => {} }
  const db = client
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = (ms: number) => { if (t) clearTimeout(t); t = setTimeout(() => { void syncNow() }, ms) }
  let lastLen = getState().outbox.length
  const unsub = subscribe(() => { const n = getState().outbox.length; if (n > lastLen) soon(1200); lastLen = n })
  const on = () => { if (boot.state === 'ready') void syncNow(); else void bootstrap() }
  const off = () => setStatus({ state: 'offline', message: 'Offline — changes are saved on this device and will sync when you reconnect.' })
  const hasWindow = typeof window !== 'undefined'
  if (hasWindow) { window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('focus', on) }
  const iv = setInterval(() => { void syncNow() }, 30000)
  const ch = db.channel('dayflow-' + uid)
  for (const col of COLLECTIONS) ch.on('postgres_changes' as never, { event: '*', schema: 'public', table: TABLE[col], filter: `user_id=eq.${uid}` } as never, () => soon(400))
  ch.subscribe()
  void bootstrap()
  stopCurrent = () => {
    unsub(); if (t) clearTimeout(t); clearInterval(iv)
    if (hasWindow) { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('focus', on) }
    void db.removeChannel(ch)
  }
  return stopSync
}
export function stopSync() { stopCurrent?.(); stopCurrent = null; boot = { state: 'loading', message: '' } }
