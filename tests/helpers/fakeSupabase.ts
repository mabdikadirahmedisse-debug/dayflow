/**
 * In-memory stand-in for the parts of Supabase the sync engine uses (PostgREST upsert/select,
 * realtime channel stubs). It applies the same rules as the database migration, which are tested
 * for real in tests/db (newest edit wins, future clamp, tombstones drop data, per-user isolation),
 * and it returns timestamps in Postgres's text format (…00.12+00:00), not JavaScript's.
 */
type Row = { id: string; user_id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: number; synced_at: number }
type Prefs = { user_id: string; prefs: Record<string, unknown>; display_name: string; updated_at: number }

/** Postgres-style timestamptz text: trailing zeros of the fraction trimmed, "+00:00" offset. */
export function pgTs(ms: number): string {
  const iso = new Date(ms).toISOString() // 2026-12-20T12:00:00.120Z
  const [base, frac] = iso.slice(0, -1).split('.')
  const f = frac.replace(/0+$/, '')
  return `${base}${f ? '.' + f : ''}+00:00`
}

export class FakeServer {
  tables = new Map<string, Map<string, Row>>()
  prefs = new Map<string, Prefs>()
  /** Server clock (ms). Tests move it explicitly. */
  now = Date.parse('2026-12-20T12:00:00Z')
  private seq = 0
  online = true
  /** Make the next request fail with this message (after optionally applying the write). */
  failNext: { message: string; afterApply?: boolean } | null = null
  requests = 0
  /** Number of rows in each upsert request (to check request sizes). */
  batches: number[] = []

  table(name: string) { let t = this.tables.get(name); if (!t) { t = new Map(); this.tables.set(name, t) } return t }
  private stamp() { return this.now + ++this.seq } // strictly increasing synced_at
  private clamp(ms: number) { return Math.min(ms, this.now + 5 * 60 * 1000) }

  upsert(user: string, name: string, rows: { id: string; user_id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }[]) {
    const t = this.table(name)
    this.batches.push(rows.length)
    for (const r of rows) if (r.user_id !== user || (t.get(r.id) && t.get(r.id)!.user_id !== user)) return { error: { message: `new row violates row-level security policy for table "${name}"` } }
    for (const r of rows) {
      const old = t.get(r.id)
      let next: Row = { id: r.id, user_id: user, data: r.data, deleted: r.deleted, updated_at: this.clamp(Date.parse(r.updated_at)), synced_at: 0 }
      if (old && next.updated_at < old.updated_at) next = { ...old }
      if (next.deleted) next.data = null
      next.synced_at = this.stamp()
      t.set(r.id, next)
    }
    return { error: null }
  }
  upsertPrefs(user: string, p: { user_id: string; prefs: Record<string, unknown>; display_name: string; updated_at: string }) {
    if (p.user_id !== user) return { error: { message: 'new row violates row-level security policy for table "preferences"' } }
    const old = this.prefs.get(user)
    const next: Prefs = { user_id: user, prefs: p.prefs, display_name: p.display_name, updated_at: this.clamp(Date.parse(p.updated_at)) }
    this.prefs.set(user, old && next.updated_at < old.updated_at ? old : next)
    return { error: null }
  }
  select(user: string, name: string, after: string, limit: number) {
    const a = Date.parse(after)
    const data = [...this.table(name).values()].filter(r => r.user_id === user && r.synced_at > a).sort((x, y) => x.synced_at - y.synced_at).slice(0, limit)
      .map(r => ({ id: r.id, data: r.data, deleted: r.deleted, updated_at: pgTs(r.updated_at), synced_at: pgTs(r.synced_at) }))
    return { data, error: null }
  }
  /** Simulates a row whose transaction committed late: it becomes visible with an older synced_at. */
  insertLate(user: string, name: string, id: string, data: Record<string, unknown>, syncedAt: number) {
    this.table(name).set(id, { id, user_id: user, data, deleted: false, updated_at: syncedAt, synced_at: syncedAt })
  }
  rowsOf(user: string, name: string) { return [...this.table(name).values()].filter(r => r.user_id === user) }
}

/** A Supabase-client-shaped object bound to one signed-in user (what RLS sees as auth.uid()). */
export function fakeClient(server: FakeServer, user: string) {
  const gate = <T>(apply: () => T): Promise<T | { data: null; error: { message: string } }> => {
    server.requests++
    if (!server.online) return Promise.resolve({ data: null, error: { message: 'TypeError: Failed to fetch' } })
    const f = server.failNext
    if (f) {
      server.failNext = null
      if (f.afterApply) apply()
      return Promise.resolve({ data: null, error: { message: f.message } })
    }
    return Promise.resolve(apply())
  }
  return {
    from(name: string) {
      return {
        upsert(rows: unknown) {
          return name === 'preferences'
            ? gate(() => server.upsertPrefs(user, rows as never))
            : gate(() => server.upsert(user, name, rows as never))
        },
        select() {
          const q = { after: '1970-01-01T00:00:00Z', lim: 1000, eqUser: '' }
          const chain = {
            gt(_c: string, v: string) { q.after = v; return chain },
            order() { return chain },
            limit(n: number) { q.lim = n; return gate(() => server.select(user, name, q.after, q.lim)) },
            eq(_c: string, v: string) { q.eqUser = v; return chain },
            maybeSingle() {
              return gate(() => {
                const p = q.eqUser === user ? server.prefs.get(user) : undefined
                return { data: p ? { prefs: p.prefs, display_name: p.display_name, updated_at: pgTs(p.updated_at) } : null, error: null }
              })
            },
          }
          return chain
        },
      }
    },
    channel() { const ch = { on() { return ch }, subscribe() { return ch } }; return ch },
    removeChannel() { return Promise.resolve('ok') },
  }
}
