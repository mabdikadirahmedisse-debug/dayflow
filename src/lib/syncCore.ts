/**
 * Pure sync rules shared by the store and the sync engine (no I/O, fully unit-tested).
 *
 * Conflict rule: per record, the newest edit wins ("last write wins"), using the server's
 * updated_at. The database enforces the same rule (see the guard trigger in
 * supabase/migrations/20261220000000_cloud_hardening.sql), so devices converge.
 */

/** Pull window overlap: rows committed slightly out of timestamp order are still picked up. */
export const PULL_OVERLAP_MS = 2 * 60 * 1000
/** Matches the per-row size limit in the database (data column, bytes of JSON text). */
export const MAX_ROW_BYTES = 256 * 1024

/** Parses any ISO-8601 / Postgres timestamp to epoch ms. Never compare timestamps as strings:
 *  the app writes `…00.120Z`, Postgres returns `…00.12+00:00`. Invalid or missing → 0. */
export function toMs(s: string | null | undefined): number {
  if (!s) return 0
  const n = Date.parse(s)
  return Number.isFinite(n) ? n : 0
}
export const toISO = (s: string) => new Date(toMs(s)).toISOString()

export interface RemoteRow { id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string; synced_at?: string }
export interface PendingInfo { deleted: boolean; ts: string }
interface Rec { id: string; updatedAt: string }

/**
 * Merges rows from the server into a local collection.
 *  - A local change that hasn't been uploaded yet (pending) wins unless the server copy is newer.
 *  - A pending local delete is never undone by an older server copy (no "resurrection").
 *  - Otherwise the server copy is applied when it is at least as new as the local one.
 * Returns the new array (same reference when nothing changed) and the ids whose pending local
 * change lost to a newer server copy (the caller drops those from the outbox).
 */
export function mergeRows<T extends Rec>(local: T[], rows: RemoteRow[], pending: Map<string, PendingInfo>): { next: T[]; superseded: string[] } {
  let next = local, copied = false
  const superseded: string[] = []
  const write = () => { if (!copied) { next = [...local]; copied = true } }
  for (const r of rows) {
    const remoteT = toMs(r.updated_at)
    const i = next.findIndex(x => x.id === r.id)
    const cur = i >= 0 ? next[i] : null
    const p = pending.get(r.id)
    if (p) {
      const localT = p.deleted ? toMs(p.ts) : toMs(cur?.updatedAt ?? p.ts)
      if (localT >= remoteT) continue
      superseded.push(r.id)
    } else if (cur && toMs(cur.updatedAt) > remoteT) continue
    if (r.deleted) { if (i >= 0) { write(); next.splice(i, 1) } continue }
    // The stored copy takes the server's timestamp (it may have clamped a skewed device clock).
    const item = { ...(r.data ?? {}), id: r.id, updatedAt: toISO(r.updated_at) } as unknown as T
    write(); if (i >= 0) next[i] = item; else next.push(item)
  }
  return { next, superseded }
}

/** Where the next pull starts: a little before the cursor (see PULL_OVERLAP_MS). */
export function pullStart(cursor: string | undefined): string {
  if (!cursor) return '1970-01-01T00:00:00.000Z'
  return new Date(Math.max(0, toMs(cursor) - PULL_OVERLAP_MS)).toISOString()
}

/** Later of two timestamps (cursor bookkeeping). */
export const maxTs = (a: string | undefined, b: string) => (!a || toMs(b) > toMs(a) ? b : a)

export interface OutItem { id: string; deleted: boolean; ts: string }
export interface PushRow { id: string; user_id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }

const byteLength = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length

/** Builds upsert rows for outbox items.
 *  - Oversized records are held back (they would make the whole batch fail) and reported.
 *  - A queued *edit* whose record is missing locally is never turned into a delete: only an explicit
 *    queued delete produces a tombstone. Such items are reported as orphaned and simply dropped. */
export function buildPushRows(items: OutItem[], records: Rec[], userId: string): { rows: PushRow[]; tooLarge: string[]; orphaned: string[] } {
  const rows: PushRow[] = [], tooLarge: string[] = [], orphaned: string[] = []
  for (const o of items) {
    if (o.deleted) { rows.push({ id: o.id, user_id: userId, data: null, deleted: true, updated_at: o.ts }); continue }
    const rec = records.find(d => d.id === o.id)
    if (!rec) { orphaned.push(o.id); continue }
    if (byteLength(rec) > MAX_ROW_BYTES) { tooLarge.push(o.id); continue }
    rows.push({ id: o.id, user_id: userId, data: rec as unknown as Record<string, unknown>, deleted: false, updated_at: rec.updatedAt })
  }
  return { rows, tooLarge, orphaned }
}

/** Splits rows into upsert requests of at most maxRows rows and roughly maxBytes of JSON each. */
export function chunkRows<T>(rows: T[], maxRows = 200, maxBytes = 900 * 1024): T[][] {
  const out: T[][] = []; let cur: T[] = [], size = 0
  for (const r of rows) {
    const n = byteLength(r)
    if (cur.length && (cur.length >= maxRows || size + n > maxBytes)) { out.push(cur); cur = []; size = 0 }
    cur.push(r); size += n
  }
  if (cur.length) out.push(cur)
  return out
}

/** Errors that will fail again on retry for the same row (access rules, constraints, bad data),
 *  as opposed to transient ones (network, timeouts, rate limits, server errors). */
export function isPermanentRowError(msg: string): boolean {
  if (/fetch|network|timeout|timed out|rate limit|too many|429|5\d\d|gateway|unavailable|jwt|token/i.test(msg)) return false
  return /row-level security|violates|permission denied|invalid input|out of range|malformed|cannot change/i.test(msg)
}

export interface QueuedItem { col: string; id: string; deleted: boolean; ts: string }
/** Union of two outboxes (another browser tab saved its queue): per record, the later entry wins. */
export function mergeOutboxes<T extends QueuedItem>(mine: T[], theirs: T[]): T[] {
  const m = new Map<string, T>()
  for (const o of [...mine, ...theirs]) {
    const k = o.col + ':' + o.id, cur = m.get(k)
    if (!cur || toMs(o.ts) > toMs(cur.ts)) m.set(k, o)
  }
  return [...m.values()]
}

/**
 * Another tab saved its copy of the data. Take it, except for records this tab has changed and not
 * uploaded yet: those keep this tab's version (or stay deleted). Prevents a fresh local edit from
 * being wiped by the other tab's slightly older copy.
 */
export function mergeTabData<D extends Record<string, Rec[]>>(mine: D, theirs: D, pending: QueuedItem[]): D {
  const out = { ...theirs } as Record<string, Rec[]>
  for (const o of pending) {
    const local = (mine[o.col] ?? []).find(r => r.id === o.id)
    const arr = [...(out[o.col] ?? [])].filter(r => r.id !== o.id)
    if (!o.deleted && local) arr.push(local)
    out[o.col] = arr
  }
  return out as D
}

/** Settings merge. With no local change waiting to upload, the server copy is the truth. With one
 *  waiting, the server copy wins only if it is newer (newest wins, matching the database rule). */
export function shouldApplyRemotePrefs(remoteUpdatedAt: string, localUpdatedAt: string, hasPending: boolean): boolean {
  if (!hasPending || !localUpdatedAt) return true
  return toMs(remoteUpdatedAt) > toMs(localUpdatedAt)
}
