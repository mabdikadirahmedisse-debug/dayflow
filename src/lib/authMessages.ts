/**
 * Plain-language messages for Supabase Auth errors and for errors Supabase puts in the address when an
 * email link fails (expired, already used). Pure functions, unit-tested.
 */
export function friendlyAuthError(msg: string): string {
  const m = msg.toLowerCase()
  if (m.includes('invalid login credentials')) return 'Email or password is incorrect.'
  if (m.includes('email not confirmed')) return 'Please confirm your email first: open the link we sent you, or send a new one below.'
  if (m.includes('user already registered') || m.includes('already been registered')) return 'An account with this email already exists. Sign in, or reset your password.'
  const wait = /after (\d+) seconds?/.exec(m)
  if (wait) return `For security, please wait ${wait[1]} seconds before trying again.`
  if (m.includes('rate limit') || m.includes('too many requests') || m.includes('429')) return 'Too many attempts. Please wait a few minutes and try again.'
  if (m.includes('same password') || m.includes('different from the old')) return 'The new password must be different from your current one.'
  if (m.includes('password should be') || m.includes('weak password') || m.includes('password is known')) return 'Choose a stronger password: at least 8 characters with letters and numbers, not a common password.'
  if (m.includes('signup') && m.includes('disabled')) return 'New sign-ups are paused right now. Please try again later.'
  if (m.includes('invalid email') || m.includes('unable to validate email')) return 'Enter a valid email address.'
  if (m.includes('failed to fetch') || m.includes('network') || m.includes('load failed')) return 'Can’t reach the account service. Check your internet connection and try again.'
  return msg
}

/** Error Supabase appended to the address after a failed email link (#error=…&error_description=…). */
export function authRedirectError(href: string): string | null {
  let url: URL
  try { url = new URL(href) } catch { return null }
  const params = new URLSearchParams(url.hash.replace(/^#/, ''))
  url.searchParams.forEach((v, k) => { if (!params.has(k)) params.set(k, v) })
  const code = params.get('error_code') ?? '', desc = params.get('error_description') ?? '', err = params.get('error') ?? ''
  if (!code && !desc && !err) return null
  if (code === 'otp_expired' || /expired|invalid/i.test(desc)) return 'This link has expired or was already used. Request a new one below.'
  return desc ? desc.replace(/\+/g, ' ') : 'The link could not be used. Request a new one below.'
}

/** Seconds left before an email action (resend, reset) may be repeated; avoids hitting email limits. */
const COOLDOWN_S = 60
const last = new Map<string, number>()
export function cooldownLeft(action: string, now = Date.now()): number {
  const t = last.get(action); return t ? Math.max(0, Math.ceil((t + COOLDOWN_S * 1000 - now) / 1000)) : 0
}
export function startCooldown(action: string, now = Date.now()) { last.set(action, now) }
