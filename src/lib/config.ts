/**
 * Decides how DAYFLOW connects to its backend. Pure (no browser APIs) so it can be unit-tested
 * and reused by the build check in vite.config.ts.
 *
 * - cloud:        Supabase URL + public anon/publishable key present and valid. The public build.
 * - local:        device-only accounts. ONLY for development (`npm run dev`) or when explicitly
 *                 enabled with VITE_ALLOW_LOCAL_MODE=true (automated browser tests). Never a
 *                 silent fallback.
 * - unconfigured: anything else. The app shows a "not connected" screen instead of sign-up.
 */
export type Backend =
  | { mode: 'cloud'; url: string; key: string }
  | { mode: 'local' }
  | { mode: 'unconfigured'; problem: string }

export interface BackendEnv {
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_ANON_KEY?: string
  VITE_ALLOW_LOCAL_MODE?: string
  DEV?: boolean
}

const b64urlDecode = (s: string) => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/')
  return atob(b + '='.repeat((4 - (b.length % 4)) % 4))
}

/** Detects keys that must never be shipped to browsers. */
export function secretKeyKind(key: string): 'secret' | 'service_role' | null {
  const k = key.trim()
  if (k.startsWith('sb_secret_')) return 'secret'
  const parts = k.split('.')
  if (parts.length === 3) {
    try { if (JSON.parse(b64urlDecode(parts[1])).role === 'service_role') return 'service_role' } catch { /* not a JWT */ }
  }
  return null
}

/** Returns a problem description, or null when the pair is usable in a browser. */
export function checkSupabaseConfig(url: string, key: string): string | null {
  let u: URL
  try { u = new URL(url) } catch { return 'VITE_SUPABASE_URL is not a valid URL.' }
  const localHost = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && localHost)) return 'VITE_SUPABASE_URL must start with https://.'
  if (secretKeyKind(key)) return 'VITE_SUPABASE_ANON_KEY contains a SECRET key (service_role / sb_secret_). It must never be put in a website. Use the anon or publishable key, and rotate the secret key in Supabase.'
  if (key.trim().length < 20) return 'VITE_SUPABASE_ANON_KEY looks incomplete.'
  return null
}

export function resolveBackend(env: BackendEnv): Backend {
  const url = (env.VITE_SUPABASE_URL ?? '').trim()
  const key = (env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  const allowLocal = env.DEV === true || env.VITE_ALLOW_LOCAL_MODE === 'true'
  if (!url && !key) return allowLocal ? { mode: 'local' } : { mode: 'unconfigured', problem: 'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set.' }
  if (!url) return { mode: 'unconfigured', problem: 'VITE_SUPABASE_URL is not set.' }
  if (!key) return { mode: 'unconfigured', problem: 'VITE_SUPABASE_ANON_KEY is not set.' }
  const problem = checkSupabaseConfig(url, key)
  return problem ? { mode: 'unconfigured', problem } : { mode: 'cloud', url, key }
}

/**
 * Build-time guard (vite.config.ts). Always refuses a secret key. With requireCloud (the public
 * deployment) it also refuses any build that is not a valid cloud configuration.
 * Returns an error message, or null when the build may continue.
 */
export function buildConfigError(env: BackendEnv, requireCloud: boolean): string | null {
  const key = env.VITE_SUPABASE_ANON_KEY ?? ''
  if (key && secretKeyKind(key)) return 'Refusing to build: VITE_SUPABASE_ANON_KEY is a secret key. Use the anon/publishable key.'
  if (!requireCloud) return null
  if (env.VITE_ALLOW_LOCAL_MODE === 'true') return 'Refusing to build: VITE_ALLOW_LOCAL_MODE must not be set for the public build.'
  const b = resolveBackend({ ...env, DEV: false })
  return b.mode === 'cloud' ? null : `Refusing to build the public site without a valid Supabase configuration: ${'problem' in b ? b.problem : 'local mode is not allowed'}`
}
