import { useEffect, useState } from 'react'
import { supabase, CLOUD } from './supabase'
import { Profile } from './types'
import { uid, nowISO } from './util'
import { loadUser, unloadUser, wipeUserData, getState } from './store'

/**
 * Two modes:
 *  - cloud: Supabase Auth (email+password, verification, reset, Google OAuth if enabled in the user's Supabase project)
 *  - local: account stored on this device only. Password is hashed with PBKDF2 (WebCrypto). No email features.
 */
interface LocalAccount { id: string; email: string; name: string; salt: string; hash: string; createdAt: string }
const ACC = 'dayflow:accounts', SES = 'dayflow:session'
const accounts = (): LocalAccount[] => { try { return JSON.parse(localStorage.getItem(ACC) ?? '[]') } catch { return [] } }
const saveAccounts = (a: LocalAccount[]) => localStorage.setItem(ACC, JSON.stringify(a))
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

type AuthStatus = 'loading' | 'signedOut' | 'signedIn'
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
    const { data } = await supabase.auth.getSession()
    if (data.session) enterCloud(data.session.user); else set('signedOut')
    supabase.auth.onAuthStateChange((_e, session) => {
      if (session && getState().userId !== session.user.id) enterCloud(session.user)
      if (!session && status === 'signedIn') { unloadUser(); set('signedOut') }
    })
  } else {
    const id = localStorage.getItem(SES); const a = accounts().find(x => x.id === id)
    if (a) { loadUser(a.id, { id: a.id, email: a.email, name: a.name, createdAt: a.createdAt }); set('signedIn') } else set('signedOut')
  }
}
function enterCloud(u: { id: string; email?: string; created_at: string; user_metadata?: Record<string, unknown> }) {
  loadUser(u.id, { id: u.id, email: u.email ?? '', name: String(u.user_metadata?.name ?? u.email?.split('@')[0] ?? ''), createdAt: u.created_at })
  set('signedIn')
}

export async function signUp(email: string, password: string, name: string): Promise<{ error?: string; needsVerification?: boolean }> {
  email = email.trim().toLowerCase()
  if (!validEmail(email)) return { error: 'Enter a valid email address.' }
  const pe = validatePassword(password); if (pe) return { error: pe }
  if (CLOUD && supabase) {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: location.origin + import.meta.env.BASE_URL } })
    if (error) return { error: error.message }
    return { needsVerification: !data.session }
  }
  const all = accounts(); if (all.some(a => a.email === email)) return { error: 'An account with this email already exists on this device.' }
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)))
  const acc: LocalAccount = { id: uid(), email, name: name.trim(), salt, hash: await hashPw(password, salt), createdAt: nowISO() }
  saveAccounts([...all, acc]); localStorage.setItem(SES, acc.id)
  loadUser(acc.id, { id: acc.id, email, name: acc.name, createdAt: acc.createdAt }); set('signedIn'); return {}
}
export async function signIn(email: string, password: string): Promise<{ error?: string }> {
  email = email.trim().toLowerCase()
  if (CLOUD && supabase) { const { error } = await supabase.auth.signInWithPassword({ email, password }); return error ? { error: error.message } : {} }
  const a = accounts().find(x => x.email === email)
  if (!a || (await hashPw(password, a.salt)) !== a.hash) return { error: 'Email or password is incorrect.' }
  localStorage.setItem(SES, a.id); loadUser(a.id, { id: a.id, email: a.email, name: a.name, createdAt: a.createdAt }); set('signedIn'); return {}
}
export async function signInWithGoogle(): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Google sign-in needs cloud mode (a Supabase project with the Google provider enabled).' }
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + import.meta.env.BASE_URL } })
  return error ? { error: error.message } : {}
}
export async function signOut() {
  if (supabase) await supabase.auth.signOut()
  localStorage.removeItem(SES); unloadUser(); set('signedOut')
}
export async function requestPasswordReset(email: string): Promise<{ error?: string }> {
  if (!supabase) return { error: 'local' }
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + import.meta.env.BASE_URL + 'reset' }); return error ? { error: error.message } : {}
}
export async function changePassword(current: string, next: string): Promise<{ error?: string }> {
  const pe = validatePassword(next); if (pe) return { error: pe }
  if (supabase) { const { error } = await supabase.auth.updateUser({ password: next }); return error ? { error: error.message } : {} }
  const all = accounts(); const a = all.find(x => x.id === getState().userId); if (!a) return { error: 'Not signed in.' }
  if ((await hashPw(current, a.salt)) !== a.hash) return { error: 'Current password is incorrect.' }
  a.salt = b64(crypto.getRandomValues(new Uint8Array(16))); a.hash = await hashPw(next, a.salt); saveAccounts(all); return {}
}
export async function setNewPasswordFromLink(next: string): Promise<{ error?: string }> {
  const pe = validatePassword(next); if (pe) return { error: pe }
  if (!supabase) return { error: 'Password links only exist in cloud mode.' }
  const { error } = await supabase.auth.updateUser({ password: next }); return error ? { error: error.message } : {}
}
export function updateLocalAccountName(name: string) { const all = accounts(); const a = all.find(x => x.id === getState().userId); if (a) { a.name = name; saveAccounts(all) } }
export async function resendVerification(email: string) { if (supabase) await supabase.auth.resend({ type: 'signup', email }) }

/** Deletes the account and every record. Cloud: calls the delete_my_account() SQL function (see supabase/schema.sql). */
export async function deleteAccount(): Promise<{ error?: string }> {
  const id = getState().userId; if (!id) return { error: 'Not signed in.' }
  if (supabase) { const { error } = await supabase.rpc('delete_my_account'); if (error) return { error: error.message } }
  else saveAccounts(accounts().filter(a => a.id !== id))
  unloadUser(); wipeUserData(id); localStorage.removeItem(SES)
  if (supabase) await supabase.auth.signOut()
  set('signedOut'); return {}
}
export function profileFromState(): Profile | null { return getState().profile }
