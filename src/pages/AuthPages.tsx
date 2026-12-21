import { useState, useEffect, ReactNode } from 'react'
import { Spinner } from '../components/ui'
import { Link, useNavigate } from 'react-router-dom'
import { Mail, Lock, User, Loader2, AlertCircle, CheckCircle2, HardDrive, CloudOff, KeyRound } from 'lucide-react'
import { signIn, signUp, signInWithGoogle, requestPasswordReset, setNewPasswordFromLink, verifyRecoveryCode, keepCurrentPassword, validatePassword, validEmail, resendVerification, useAuth, takeSessionEndedNotice } from '../lib/auth'
import { authRedirectError, cooldownLeft } from '../lib/authMessages'
import { CLOUD, LOCAL_MODE, BACKEND } from '../lib/supabase'
import { Logo } from '../components/Logo'

function Shell({ title, sub, children, foot }: { title: string; sub?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return <div className="min-h-full flex flex-col lg:flex-row">
    <div className="hidden lg:flex flex-1 flex-col justify-between p-12 border-r border-ink-800 bg-[radial-gradient(ellipse_at_top_left,rgb(var(--c-800))_0%,transparent_60%)]">
      <Logo />
      <div><div className="font-display text-5xl leading-[1.1] text-ink-50 max-w-md">Your entire life,<br /><span className="text-ink-400">organized in one place.</span></div>
        <div className="mt-8 grid grid-cols-2 gap-3 max-w-md text-sm text-ink-400">{['Tasks & projects', 'Calendar', 'Habits', 'Notes', 'Goals', 'Finance', 'Analytics', 'Assistant'].map(x => <div key={x} className="flex items-center gap-2"><span className="h-1 w-1 rounded-full bg-ink-500" />{x}</div>)}</div></div>
      <div className="text-xs text-ink-500">Every feature free. No subscriptions, no paywalls.</div>
    </div>
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="lg:hidden mb-10"><Logo /></div>
        <h1 className="h-display text-2xl">{title}</h1>{sub && <p className="text-sm text-ink-400 mt-1.5">{sub}</p>}
        <div className="mt-7">{children}</div>
        {foot && <div className="mt-6 text-sm text-ink-500">{foot}</div>}
        <div className="mt-10 flex gap-4 text-[11px] text-ink-500"><a className="hover:text-ink-300" href={import.meta.env.BASE_URL + 'privacy.html'} data-testid="privacy-link">Privacy Policy</a><a className="hover:text-ink-300" href={import.meta.env.BASE_URL + 'terms.html'}>Terms of Service</a></div>
        {LOCAL_MODE && <div className="mt-8 flex gap-2 rounded-xl border border-ink-800 p-3 text-[11px] text-ink-500 leading-relaxed" data-testid="dev-mode-note"><HardDrive size={14} className="shrink-0 mt-0.5" /><span><b className="text-ink-300">Development mode.</b> Accounts and data stay in this browser only. The public version of DAYFLOW always uses cloud accounts.</span></div>}
      </div>
    </div>
  </div>
}
function In({ icon, ...p }: { icon: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <div className="relative"><span className="absolute left-3 top-3 text-ink-500">{icon}</span><input {...p} className="input !h-11 !pl-10" /></div>
}
const Err = ({ e }: { e: string | null }) => e ? <div className="flex items-start gap-2 text-sm text-red-400 bg-red-500/5 border border-red-500/20 rounded-lg px-3 py-2" role="alert"><AlertCircle size={15} className="shrink-0 mt-0.5" />{e}</div> : null
// Shown only when the Google provider has been enabled in Supabase (VITE_GOOGLE_SIGN_IN=true);
// otherwise the button would lead to a Supabase error page.
const GOOGLE = CLOUD && import.meta.env.VITE_GOOGLE_SIGN_IN === 'true'
function Google({ setErr }: { setErr: (e: string) => void }) {
  if (!GOOGLE) return null
  return <><button type="button" className="btn-outline w-full !h-11" onClick={async () => { const r = await signInWithGoogle(); if (r.error) setErr(r.error) }}><svg width="16" height="16" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>Continue with Google</button>
    <div className="flex items-center gap-3 my-5 text-[11px] uppercase tracking-widest text-ink-500"><span className="h-px flex-1 bg-ink-800" />or<span className="h-px flex-1 bg-ink-800" /></div></>
}

/** A clearly visible "send again" button with a countdown while the 60-second resend limit applies. */
function SendAgain({ label, cooldownKey, send }: { label: string; cooldownKey: string; send: () => Promise<{ error?: string }> }) {
  const [wait, setWait] = useState(() => cooldownLeft(cooldownKey)); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  useEffect(() => { const t = setInterval(() => setWait(cooldownLeft(cooldownKey)), 1000); return () => clearInterval(t) }, [cooldownKey])
  return <div className="mt-3">
    <button type="button" className="btn-outline w-full !h-11" data-testid="send-again" disabled={busy || wait > 0} onClick={async () => { setBusy(true); setMsg(null); const r = await send(); setBusy(false); setMsg(r.error ?? 'Sent. Check your inbox and spam folder.'); setWait(cooldownLeft(cooldownKey)) }}>
      {busy && <Loader2 size={15} className="animate-spin" />}{wait > 0 ? `${label} in ${wait} s` : label}</button>
    {msg && <div className="mt-2 text-xs text-ink-400" role="status">{msg}</div>}
  </div>
}

export function LoginPage() {
  const nav = useNavigate(); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(() => authRedirectError(location.href))
  const [ended] = useState(() => takeSessionEndedNotice())
  const [unconfirmed, setUnconfirmed] = useState(false); const [resent, setResent] = useState<string | null>(null)
  return <Shell title="Welcome back" sub="Sign in to continue to DAYFLOW." foot={<>New here? <Link to="/signup" className="text-ink-100 underline underline-offset-2">Create a free account</Link></>}>
    {ended && <div className="mb-4 text-sm text-ink-300 border border-ink-800 rounded-lg px-3 py-2" data-testid="session-ended">Your session ended. Sign in again — any changes not yet synced are kept on this device and will upload after you sign in.</div>}
    <Google setErr={setErr} />
    <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setErr(null); setResent(null); if (!validEmail(email)) { setErr('Enter a valid email address.'); return } setBusy(true); const r = await signIn(email, pw); setBusy(false); setUnconfirmed(!!r.unconfirmed); if (r.error) setErr(r.error); else nav('/') }}>
      <In icon={<Mail size={16} />} type="email" autoComplete="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} aria-label="Email" data-testid="email" />
      <In icon={<Lock size={16} />} type="password" autoComplete="current-password" placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} aria-label="Password" data-testid="password" />
      <Err e={err} />
      {unconfirmed && <button type="button" className="btn-outline w-full" onClick={async () => { const r = await resendVerification(email); setResent(r.error ?? 'Confirmation email sent. Check your inbox and spam folder.') }}>Resend confirmation email</button>}
      {resent && <div className="text-xs text-ink-400" role="status">{resent}</div>}
      <button className="btn-primary w-full !h-11" disabled={busy || !email || !pw} data-testid="login-submit">{busy && <Loader2 size={15} className="animate-spin" />}Sign in</button>
      <div className="text-right"><Link to="/forgot" className="text-xs text-ink-500 hover:text-ink-200">Forgot password?</Link></div>
    </form>
  </Shell>
}
export function SignupPage() {
  const nav = useNavigate(); const [f, setF] = useState({ name: '', email: '', pw: '' }); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [verify, setVerify] = useState(false)
  const pwErr = f.pw ? validatePassword(f.pw) : null
  if (verify) return <Shell title="Check your email" sub={<>We sent a verification link to <b className="text-ink-200">{f.email}</b>. Open it to activate your account. It can take a few minutes; check your spam folder too.</>} foot={<Link to="/login" className="underline">Back to sign in</Link>}><CheckCircle2 size={40} className="text-accent" /><SendAgain label="Send email again" cooldownKey={'resend:' + f.email.trim().toLowerCase()} send={() => resendVerification(f.email)} /></Shell>
  return <Shell title="Create your account" sub="Free forever. No credit card, no trial, no limits." foot={<>Already have an account? <Link to="/login" className="text-ink-100 underline underline-offset-2">Sign in</Link></>}>
    <Google setErr={setErr} />
    <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setErr(null); if (!f.name.trim()) { setErr('Enter your name.'); return } setBusy(true); const r = await signUp(f.email, f.pw, f.name); setBusy(false); if (r.error) setErr(r.error); else if (r.needsVerification) setVerify(true); else nav('/onboarding') }}>
      <In icon={<User size={16} />} autoComplete="name" placeholder="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} aria-label="Name" data-testid="name" />
      <In icon={<Mail size={16} />} type="email" autoComplete="email" placeholder="Email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} aria-label="Email" data-testid="email" />
      <In icon={<Lock size={16} />} type="password" autoComplete="new-password" placeholder="Password (8+ chars, letters & numbers)" value={f.pw} onChange={e => setF({ ...f, pw: e.target.value })} aria-label="Password" data-testid="password" />
      {pwErr && <div className="text-xs text-ink-500">{pwErr}</div>}
      <Err e={err} />
      <button className="btn-primary w-full !h-11" disabled={busy || !f.email || !f.pw || !!pwErr} data-testid="signup-submit">{busy && <Loader2 size={15} className="animate-spin" />}Create account</button>
    </form>
  </Shell>
}
export function ForgotPage() {
  const nav = useNavigate()
  const [email, setEmail] = useState(''); const [state, setState] = useState<'idle' | 'sent' | 'local'>('idle'); const [err, setErr] = useState<string | null>(null)
  const [code, setCode] = useState(''); const [busy, setBusy] = useState(false)
  if (state === 'sent') return <Shell title="Check your email" sub={<>If an account exists for <b className="text-ink-200">{email}</b>, we sent it a code and a link. Enter the code here, or tap the link in the email. It can take a few minutes; check your spam folder too.</>} foot={<Link to="/login" className="underline">Back to sign in</Link>}>
    <form className="space-y-3" data-testid="reset-code-form" onSubmit={async e => { e.preventDefault(); setErr(null); setBusy(true); const r = await verifyRecoveryCode(email, code); setBusy(false); if (r.error) setErr(r.error); else nav('/reset') }}>
      <In icon={<KeyRound size={16} />} inputMode="numeric" autoComplete="one-time-code" placeholder="Code from the email" value={code} onChange={e => setCode(e.target.value)} aria-label="Code from the email" data-testid="reset-code" />
      <Err e={err} />
      <button className="btn-primary w-full !h-11" disabled={busy || code.replace(/\s/g, '').length < 6}>{busy && <Loader2 size={15} className="animate-spin" />}Continue</button>
    </form>
    <SendAgain label="Send code again" cooldownKey={'reset:' + email.trim().toLowerCase()} send={() => requestPasswordReset(email)} />
  </Shell>
  return <Shell title="Reset your password" sub={CLOUD ? 'We’ll email you a code and a secure link.' : undefined} foot={<Link to="/login" className="underline">Back to sign in</Link>}>
    {CLOUD ? <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setErr(null); const r = await requestPasswordReset(email); if (r.error) setErr(r.error); else setState('sent') }}>
      <In icon={<Mail size={16} />} type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} aria-label="Email" /><Err e={err} /><button className="btn-primary w-full !h-11" disabled={!validEmail(email)}>Send code</button></form>
      : <div className="text-sm text-ink-400 space-y-3 leading-relaxed"><p>This DAYFLOW installation runs in <b className="text-ink-200">local mode</b>, so there is no email service and no server that could verify your identity. That means a forgotten local password cannot be recovered by email.</p><p>If you’re still signed in on this device, change your password in <b className="text-ink-200">Settings → Privacy & security</b>. Connecting a free Supabase project enables email password resets.</p></div>}
  </Shell>
}
export function ResetPage() {
  const nav = useNavigate(); const auth = useAuth(); const [pw, setPw] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  const [linkErr] = useState(() => authRedirectError(location.href))
  if (auth === 'loading') return <Shell title="Choose a new password"><Spinner size={20} /></Shell>
  if (linkErr || auth === 'signedOut') return <Shell title="Link expired" sub={linkErr ?? 'This password-reset link has expired or was already used.'} foot={<Link to="/login" className="underline">Back to sign in</Link>}>
    <Link to="/forgot" className="btn-primary w-full !h-11" data-testid="reset-request-new">Request a new link</Link>
  </Shell>
  const pwErr = pw ? validatePassword(pw) : null
  return <Shell title="Change your password?" sub="You’re signed in. Choose a new password, or keep your current one and continue.">
    <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setErr(null); setBusy(true); const r = await setNewPasswordFromLink(pw); setBusy(false); if (r.error) setErr(r.error); else nav('/') }}>
      <In icon={<Lock size={16} />} type="password" autoComplete="new-password" placeholder="New password" value={pw} onChange={e => setPw(e.target.value)} aria-label="New password" />
      {pwErr && <div className="text-xs text-ink-500">{pwErr}</div>}
      <Err e={err} /><button className="btn-primary w-full !h-11" disabled={busy || !pw || !!pwErr}>{busy && <Loader2 size={15} className="animate-spin" />}Save new password</button></form>
    <button type="button" className="btn-outline w-full !h-11 mt-3" data-testid="keep-password" onClick={() => { keepCurrentPassword(); nav('/') }}>Keep my current password</button>
  </Shell>
}

/** Shown instead of sign-up / sign-in when the build has no valid cloud configuration.
 *  DAYFLOW never falls back to device-only accounts in a public build. */
export function NotConnectedPage() {
  const detail = BACKEND.mode === 'unconfigured' ? BACKEND.problem : ''
  return <Shell title="DAYFLOW is temporarily unavailable" sub="This copy of DAYFLOW isn’t connected to its account service, so sign-up and sign-in are switched off. No data has been lost.">
    <div className="space-y-4" data-testid="not-connected">
      <CloudOff size={36} className="text-ink-400" />
      <p className="text-sm text-ink-400 leading-relaxed">Please try again later. If you run this site, add the Supabase URL and public key to the build configuration (see the README).</p>
      {import.meta.env.DEV && detail && <p className="text-xs text-ink-500">Details: {detail}</p>}
    </div>
  </Shell>
}
