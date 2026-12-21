import { useEffect, useState } from 'react'
import { supabase, CLOUD, LOCAL_MODE } from './supabase'
import { Profile } from './types'
import { uid, nowISO } from './util'
import { loadUser, unloadUser, wipeUserData, getState, flush } from './store'
import { kv } from './kv'
import { startSync, stopSync, syncNow } from './sync'
import { friendlyAuthError, cooldownLeft, startCooldown } from './authMessages'

/**
 * Accounts.
 *  - cloud (the public build): Supabase Auth — email + password, email verification, password reset,
 *    Google sign-in if enabled in the Supabase project. Required: there is no fallback.
 *  - local: device-only accounts (PBKDF2-hashed password) for development and automated tests only.
 *    Enabled solely by `npm run dev` or VITE_ALLOW_LOCAL_MODE=true; see src/lib/config.ts.
 *  - unconfigured: a build without a valid Supabase configuration. No sign-up or sign-in is offered.
 *
 * Email links use Supabase's default (implicit) flow rather than PKCE on purpose: PKCE links only
 * work in the same browser that requested them, and people often open verification emails on
 * another device or in a mail app's built-in browser.
 */
interface LocalAccount { id: string; email: string; name: string; salt: string; hash: string; createdAt: string }
const ACC = 'dayflow:accounts', SES = 'dayflow:session'
const accounts = (): LocalAccount[] => { try { return JSON.parse(kv.get(ACC) ?? '[]') } catch { return [] } }
const saveAccounts = (a: LocalAccount[]) => kv.set(ACC, JSON.stringify(a))
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b))))
async function hashPw(pw: string, salt: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits'])
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(salt), c => c.charCodeAt(0)), iterations: 210000 }, k, 256))
}
export function validatePassword(pw: string): string | null {
  if (pw.length < 8) return 'Use at least 8 characters.'
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Include at least one letter and one number.'
  return null
}
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim())

type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'unconfigured'
let status: AuthStatus = 'loading'
const subs = new Set<() => void>()
const set = (s: AuthStatus) => { status = s; subs.forEach(f => f()) }
export function useAuth() {
  const [, force] = useState(0)
  useEffect(() => { const f = () => force(x => x + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  return status
}

export async function initAuth() {
  if (CLOUD && supabase) {
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') recovery = true
      if (session && getState().userId !== session.user.id) enterCloud(session.user)
      // Signed out without the user asking (e.g. the session could not be refreshed): say so on the
      // sign-in page. Unsynced changes stay on this device and upload after the next sign-in.
      if (!session && status === 'signedIn') { if (!signingOut) sessionEnded = true; leaveSession() }
    })
    const { data } = await supabase.auth.getSession()
    if (data.session) { if (getState().userId !== data.session.user.id) enterCloud(data.session.user) } else if (status === 'loading') set('signedOut')
  } else if (LOCAL_MODE) {
    const id = kv.get(SES); const a = accounts().find(x => x.id === id)
    if (a) enterLocal(a); else set('signedOut')
  } else set('unconfigured')
}
/** Opens a user's session: loads their data on this device, then starts cloud sync. Each user's
 *  data lives under its own storage keys, so switching accounts never mixes data. */
function enterCloud(u: { id: string; email?: string; created_at: string; user_metadata?: Record<string, unknown> }) {
  stopSync()
  loadUser(u.id, { id: u.id, email: u.email ?? '', name: String(u.user_metadata?.name ?? u.email?.split('@')[0] ?? ''), createdAt: u.created_at })
  startSync(); set('signedIn')
}
function enterLocal(a: LocalAccount) {
  stopSync()
  loadUser(a.id, { id: a.id, email: a.email, name: a.name, createdAt: a.createdAt })
  startSync(); set('signedIn')
}
function leaveSession() { stopSync(); unloadUser(); set('signedOut') }
let signingOut = false, sessionEnded = false, recovery = false
/** True once if the last session ended on its own (expired / revoked) rather than by signing out. */
export function takeSessionEndedNotice() { const v = sessionEnded; sessionEnded = false; return v }
/** True when the current session came from a password-reset link. */
export const isRecoverySession = () => recovery

export async function signUp(email: string, password: string, name: string): Promise<{ error?: string; needsVerification?: boolean }> {
  email = email.trim().toLowerCase()
  if (!validEmail(email)) return { error: 'Enter a valid email address.' }
  const pe = validatePassword(password); if (pe) return { error: pe }
  if (CLOUD && supabase) {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: location.origin + import.meta.env.BASE_URL } })
    if (error) return { error: friendlyAuthError(error.message) }
    if (!data.session) startCooldown('resend:' + email)
    return { needsVerification: !data.session }
  }
  if (!LOCAL_MODE) return { error: NOT_CONNECTED }
  const all = accounts(); if (all.some(a => a.email === email)) return { error: 'An account with this email already exists on this device.' }
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)))
  const acc: LocalAccount = { id: uid(), email, name: name.trim(), salt, hash: await hashPw(password, salt), createdAt: nowISO() }
  saveAccounts([...all, acc]); kv.set(SES, acc.id)
  enterLocal(acc); return {}
}
export async function signIn(email: string, password: string): Promise<{ error?: string; unconfirmed?: boolean }> {
  email = email.trim().toLowerCase()
  if (CLOUD && supabase) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (!error) return {}
    return { error: friendlyAuthError(error.message), ...(/email not confirmed/i.test(error.message) ? { unconfirmed: true } : {}) }
  }
  if (!LOCAL_MODE) return { error: NOT_CONNECTED }
  const a = accounts().find(x => x.email === email)
  if (!a || (await hashPw(password, a.salt)) !== a.hash) return { error: 'Email or password is incorrect.' }
  kv.set(SES, a.id); enterLocal(a); return {}
}
export async function signInWithGoogle(): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Google sign-in needs cloud mode (a Supabase project with the Google provider enabled).' }
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + import.meta.env.BASE_URL } })
  return error ? { error: friendlyAuthError(error.message) } : {}
}
const NOT_CONNECTED = 'DAYFLOW isn’t connected to its account service. Please try again later.'

/** Changes on this device that the cloud doesn't have yet. */
export const unsyncedChanges = () => (CLOUD ? getState().outbox.length : 0)
/** Tries to upload pending changes (e.g. right before signing out). Resolves with what is still pending. */
export async function uploadPending(): Promise<number> { if (CLOUD && getState().outbox.length) await syncNow(); return unsyncedChanges() }

/**
 * Signs out of this device only (other devices stay signed in).
 * removeLocalData: also erase this account's copy on this device (shared computers). Changes not yet
 * uploaded are lost in that case, so the UI asks first.
 */
export async function signOut(opts: { removeLocalData?: boolean } = {}) {
  const id = getState().userId
  stopSync(); flush()
  signingOut = true
  try { if (supabase) await supabase.auth.signOut({ scope: 'local' }) } finally { signingOut = false }
  kv.remove(SES); unloadUser()
  if (opts.removeLocalData && id) wipeUserData(id)
  set('signedOut')
}
export async function requestPasswordReset(email: string): Promise<{ error?: string }> {
  if (!supabase) return { error: 'local' }
  email = email.trim().toLowerCase()
  const wait = cooldownLeft('reset:' + email); if (wait) return { error: `A link was just sent. You can request another in ${wait} s.` }
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + import.meta.env.BASE_URL + 'reset' })
  if (error) return { error: friendlyAuthError(error.message) }
  startCooldown('reset:' + email); return {}
}
/** Signs in with the code from the password-reset email (Supabase recovery OTP), as an alternative to the link.
 *  The session is marked as a recovery session, so the app then asks whether to set a new password. */
export async function verifyRecoveryCode(email: string, code: string): Promise<{ error?: string }> {
  if (!supabase) return { error: 'local' }
  const token = code.replace(/\s/g, '')
  if (!/^\d{6,10}$/.test(token)) return { error: 'Enter the code from the email (numbers only).' }
  recovery = true
  const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'recovery' })
  if (error) { recovery = false; return { error: /expired|invalid/i.test(error.message) ? 'That code is wrong or has expired. Check the latest email, or request a new code.' : friendlyAuthError(error.message) } }
  return {}
}
/** The user chose to keep their current password after signing in with a reset code or link. */
export function keepCurrentPassword() { recovery = false }
export async function changePassword(current: string, next: string): Promise<{ error?: string }> {
  const pe = validatePassword(next); if (pe) return { error: pe }
  if (supabase) {
    // Confirm it's really the account owner (an unlocked, signed-in device is not enough).
    const email = getState().profile?.email
    if (!email) return { error: 'Not signed in.' }
    if (!current) return { error: 'Enter your current password.' }
    const check = await supabase.auth.signInWithPassword({ email, password: current })
    if (check.error) return { error: /invalid login credentials/i.test(check.error.message) ? 'Current password is incorrect. (Signed up with Google? Use “Forgot password” on the sign-in page to set one.)' : friendlyAuthError(check.error.message) }
    const { error } = await supabase.auth.updateUser({ password: next }); return error ? { error: friendlyAuthError(error.message) } : {}
  }
  const all = accounts(); const a = all.find(x => x.id === getState().userId); if (!a) return { error: 'Not signed in.' }
  if ((await hashPw(current, a.salt)) !== a.hash) return { error: 'Current password is incorrect.' }
  a.salt = b64(crypto.getRandomValues(new Uint8Array(16))); a.hash = await hashPw(next, a.salt); saveAccounts(all); return {}
}
export async function setNewPasswordFromLink(next: string): Promise<{ error?: string }> {
  const pe = validatePassword(next); if (pe) return { error: pe }
  if (!supabase) return { error: 'Password links only exist in cloud mode.' }
  const { data } = await supabase.auth.getSession()
  if (!data.session) return { error: 'This reset link has expired or was already used. Request a new one.' }
  const { error } = await supabase.auth.updateUser({ password: next })
  if (error) return { error: friendlyAuthError(error.message) }
  recovery = false; return {}
}
export function updateLocalAccountName(name: string) { const all = accounts(); const a = all.find(x => x.id === getState().userId); if (a) { a.name = name; saveAccounts(all) } }
/** Re-sends the sign-up confirmation email (at most once a minute per address). */
export async function resendVerification(email: string): Promise<{ error?: string }> {
  if (!supabase) return { error: 'local' }
  email = email.trim().toLowerCase()
  const wait = cooldownLeft('resend:' + email); if (wait) return { error: `Please wait ${wait} s before sending another email.` }
  const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + import.meta.env.BASE_URL } })
  if (error) return { error: friendlyAuthError(error.message) }
  startCooldown('resend:' + email); return {}
}

/** Deletes the account and every record. Cloud: calls the dayflow_delete_account() SQL function (see supabase/migrations/). */
export async function deleteAccount(): Promise<{ error?: string }> {
  const id = getState().userId; if (!id) return { error: 'Not signed in.' }
  if (supabase) { const { error } = await supabase.rpc('dayflow_delete_account'); if (error) return { error: error.message } }
  else saveAccounts(accounts().filter(a => a.id !== id))
  stopSync(); unloadUser(); wipeUserData(id); kv.remove(SES)
  if (supabase) await supabase.auth.signOut({ scope: 'local' })
  set('signedOut'); return {}
}
export function profileFromState(): Profile | null { return getState().profile }
