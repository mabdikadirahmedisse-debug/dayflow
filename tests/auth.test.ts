import { describe, it, expect } from 'vitest'
import { friendlyAuthError, authRedirectError, cooldownLeft, startCooldown } from '../src/lib/authMessages'

describe('auth error messages', () => {
  it.each([
    ['Invalid login credentials', /incorrect/],
    ['Email not confirmed', /confirm your email/],
    ['User already registered', /already exists/],
    ['For security purposes, you can only request this after 42 seconds.', /wait 42 seconds/],
    ['email rate limit exceeded', /Too many attempts/],
    ['Password should be at least 8 characters.', /stronger password/],
    ['New password should be different from the old password.', /different/],
    ['Signups not allowed for this instance', /sign-ups are paused|Signups not allowed/],
    ['TypeError: Failed to fetch', /internet connection/],
  ])('%s', (input, expected) => { expect(friendlyAuthError(input)).toMatch(expected) })
  it('unknown messages pass through unchanged', () => { expect(friendlyAuthError('Something new')).toBe('Something new') })
})

describe('failed email links', () => {
  it('expired or used links (hash form, as Supabase sends them)', () => {
    expect(authRedirectError('https://x.github.io/dayflow/reset#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toMatch(/expired or was already used/)
  })
  it('query-string errors (e.g. OAuth cancelled) are reported with their description', () => {
    expect(authRedirectError('https://x.github.io/dayflow/login?error=access_denied&error_description=User+cancelled')).toBe('User cancelled')
  })
  it('normal addresses have no error', () => {
    expect(authRedirectError('https://x.github.io/dayflow/login')).toBeNull()
    expect(authRedirectError('https://x.github.io/dayflow/#access_token=abc&type=recovery')).toBeNull()
  })
})

describe('email cooldown (protects the email sending limit)', () => {
  it('blocks repeats for 60 seconds per action and address', () => {
    startCooldown('reset:a@example.com', 1_000_000)
    expect(cooldownLeft('reset:a@example.com', 1_000_000 + 10_000)).toBe(50)
    expect(cooldownLeft('reset:b@example.com', 1_000_000 + 10_000)).toBe(0)
    expect(cooldownLeft('reset:a@example.com', 1_000_000 + 60_000)).toBe(0)
  })
})
