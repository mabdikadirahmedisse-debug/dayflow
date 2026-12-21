import { describe, it, expect } from 'vitest'
import { resolveBackend, secretKeyKind, checkSupabaseConfig, buildConfigError } from '../src/lib/config'

// Fake keys shaped like Supabase's (header.payload.signature JWTs); they are not real credentials.
const jwt = (payload: object) => ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', btoa(JSON.stringify(payload)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'), 'c2lnbmF0dXJl'].join('.')
const ANON = jwt({ iss: 'supabase', ref: 'exampleref', role: 'anon' })
const SERVICE = jwt({ iss: 'supabase', ref: 'exampleref', role: 'service_role' })
const URL_OK = 'https://exampleref.supabase.co'

describe('missing or invalid Supabase configuration', () => {
  it('public build with nothing configured is "unconfigured", never local accounts', () => {
    const b = resolveBackend({ DEV: false })
    expect(b.mode).toBe('unconfigured')
  })
  it('empty strings (unset GitHub variables) count as missing', () => {
    expect(resolveBackend({ VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '  ', DEV: false }).mode).toBe('unconfigured')
  })
  it('only one of the two values set is unconfigured, even in development', () => {
    expect(resolveBackend({ VITE_SUPABASE_URL: URL_OK, DEV: true })).toMatchObject({ mode: 'unconfigured', problem: expect.stringContaining('ANON_KEY') })
    expect(resolveBackend({ VITE_SUPABASE_ANON_KEY: ANON, DEV: true })).toMatchObject({ mode: 'unconfigured', problem: expect.stringContaining('URL') })
  })
  it('device-only accounts only in development or with the explicit test flag', () => {
    expect(resolveBackend({ DEV: true }).mode).toBe('local')
    expect(resolveBackend({ VITE_ALLOW_LOCAL_MODE: 'true', DEV: false }).mode).toBe('local')
    expect(resolveBackend({ VITE_ALLOW_LOCAL_MODE: '1', DEV: false }).mode).toBe('unconfigured')
  })
  it('valid URL + anon key is cloud mode (and wins over the local flag)', () => {
    expect(resolveBackend({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: ANON, DEV: false })).toEqual({ mode: 'cloud', url: URL_OK, key: ANON })
    expect(resolveBackend({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: ANON, VITE_ALLOW_LOCAL_MODE: 'true' }).mode).toBe('cloud')
    expect(resolveBackend({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: 'sb_publishable_abcdefghijklmnopqrstuvwxyz' }).mode).toBe('cloud')
  })
  it('rejects malformed or insecure URLs', () => {
    expect(checkSupabaseConfig('exampleref.supabase.co', ANON)).toMatch(/valid URL/)
    expect(checkSupabaseConfig('http://exampleref.supabase.co', ANON)).toMatch(/https/)
    expect(checkSupabaseConfig('http://localhost:54321', ANON)).toBeNull()
  })
})

describe('secret keys are never accepted in the website', () => {
  it('detects service_role JWTs and sb_secret_ keys', () => {
    expect(secretKeyKind(SERVICE)).toBe('service_role')
    expect(secretKeyKind('sb_secret_abc123')).toBe('secret')
    expect(secretKeyKind(ANON)).toBeNull()
    expect(secretKeyKind('sb_publishable_abc')).toBeNull()
    expect(secretKeyKind('not.a.jwt')).toBeNull()
  })
  it('a secret key makes the app refuse to connect', () => {
    expect(resolveBackend({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: SERVICE }).mode).toBe('unconfigured')
  })
  it('the build refuses a secret key even when cloud is not required', () => {
    expect(buildConfigError({ VITE_SUPABASE_ANON_KEY: 'sb_secret_x' }, false)).toMatch(/secret/)
    expect(buildConfigError({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: SERVICE }, true)).toMatch(/secret/)
  })
})

describe('public build guard (DAYFLOW_REQUIRE_CLOUD=1)', () => {
  it('refuses a build without configuration', () => {
    expect(buildConfigError({}, true)).toMatch(/Refusing to build/)
  })
  it('refuses the development-accounts flag', () => {
    expect(buildConfigError({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: ANON, VITE_ALLOW_LOCAL_MODE: 'true' }, true)).toMatch(/VITE_ALLOW_LOCAL_MODE/)
  })
  it('allows a valid cloud configuration', () => {
    expect(buildConfigError({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: ANON }, true)).toBeNull()
  })
  it('development builds without configuration are allowed (they show the "not connected" screen)', () => {
    expect(buildConfigError({}, false)).toBeNull()
  })
})
