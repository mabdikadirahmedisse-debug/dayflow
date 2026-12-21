import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { resolveBackend } from './config'

/**
 * Backend selection. The public build must be cloud (Supabase); see src/lib/config.ts.
 * Only the public anon/publishable key is ever used here. Secret keys are refused at build time.
 */
export const BACKEND = resolveBackend({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  VITE_ALLOW_LOCAL_MODE: import.meta.env.VITE_ALLOW_LOCAL_MODE as string | undefined,
  DEV: import.meta.env.DEV,
})
export const supabase: SupabaseClient | null = BACKEND.mode === 'cloud'
  ? createClient(BACKEND.url, BACKEND.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null
export const CLOUD = BACKEND.mode === 'cloud'
/** Device-only accounts: development and automated tests only, never the public build. */
export const LOCAL_MODE = BACKEND.mode === 'local'
