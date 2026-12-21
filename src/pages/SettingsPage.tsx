import { useState, ReactNode, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Settings, User, Palette, Bell, Shield, Download, Trash2, Clock, LayoutDashboard, Upload, Cloud, Smartphone, KeyRound } from 'lucide-react'
import { useStore, usePrefs, setPrefs, setProfile, flush } from '../lib/store'
import { changePassword, deleteAccount, updateLocalAccountName } from '../lib/auth'
import { signOutFlow } from '../components/SignOut'
import { CLOUD } from '../lib/supabase'
import { exportAll, exportTasksCSV, importAll } from '../lib/actions'
import { notificationSupport, requestPermission } from '../lib/notify'
import { download, cx } from '../lib/util'
import { WD_LONG, todayIn } from '../lib/dates'
import { PageHeader, Field, confirmDialog, toast, Segmented } from '../components/ui'
import { TIMEZONES } from '../components/EventEditor'
import { CURRENCIES } from './FinancePage'
import { useSyncStatus, getFailed, retryFailed } from '../lib/sync'

function Card({ icon, title, children, id }: { icon: ReactNode; title: string; children: ReactNode; id?: string }) {
  return <section id={id} className="card p-5 md:p-6"><h2 className="flex items-center gap-2 text-sm font-semibold text-ink-50 mb-5">{icon}{title}</h2><div className="space-y-4">{children}</div></section>
}
const ACCENTS = [{ v: 'ivory', l: 'Ivory', c: '#ece5d6' }, { v: 'gold', l: 'Gold', c: '#d6b684' }, { v: 'sage', l: 'Sage', c: '#a0bca2' }, { v: 'sky', l: 'Sky', c: '#92b6de' }, { v: 'rose', l: 'Rose', c: '#e2a49e' }]

export function SettingsPage() {
  const prefs = usePrefs(); const profile = useStore(s => s.profile); const nav = useNavigate(); const sync = useSyncStatus()
  const failed = CLOUD ? getFailed() : []; const [retrying, setRetrying] = useState(false)
  const [name, setName] = useState(profile?.name ?? '')
  const [pw, setPw] = useState({ cur: '', next: '' }); const [pwMsg, setPwMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [perm, setPerm] = useState(notificationSupport())
  const fileRef = useRef<HTMLInputElement>(null)
  const stamp = todayIn(prefs.timezone)
  return <><PageHeader icon={<Settings size={24} className="text-ink-400" />} title="Settings" subtitle="Every feature is free. No plans, no limits, no payment details — ever." />
    <div className="grid gap-4 max-w-3xl">
      <Card icon={<User size={15} />} title="Profile">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Display name"><input className="input" value={name} onChange={e => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== profile?.name) { setProfile({ name: name.trim() }); updateLocalAccountName(name.trim()); toast('Name updated') } }} /></Field>
          <Field label="Email"><input className="input" value={profile?.email ?? ''} disabled /></Field>
        </div>
        <div className="text-xs text-ink-500">Member since {profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '—'} · {CLOUD ? 'Cloud account (Supabase)' : 'Local account on this device'}</div>
      </Card>
      <Card icon={<Palette size={15} />} title="Appearance & language">
        <Field label="Theme"><Segmented label="Theme" value={prefs.theme} onChange={theme => setPrefs({ theme })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} /></Field>
        <Field label="Accent"><div className="flex flex-wrap gap-2">{ACCENTS.map(a => <button key={a.v} aria-pressed={prefs.accent === a.v} onClick={() => setPrefs({ accent: a.v })} className={cx('flex items-center gap-2 h-8 px-3 rounded-lg border text-xs', prefs.accent === a.v ? 'border-ink-300 text-ink-50' : 'border-ink-700 text-ink-400')}><span className="h-3 w-3 rounded-full" style={{ background: a.c }} />{a.l}</button>)}</div></Field>
        <Field label="Language" hint="DAYFLOW is currently available in English only. More languages are not translated yet."><select className="input" value={prefs.language} onChange={e => setPrefs({ language: e.target.value })}><option value="en">English</option></select></Field>
      </Card>
      <Card icon={<Clock size={15} />} title="Date, time & working hours">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Time zone" hint={`Today is ${stamp} in this zone.`}><select className="input" value={prefs.timezone} onChange={e => setPrefs({ timezone: e.target.value })}>{(TIMEZONES.includes(prefs.timezone) ? TIMEZONES : [prefs.timezone, ...TIMEZONES]).map(z => <option key={z}>{z}</option>)}</select></Field>
          <Field label="Date format"><select className="input" value={prefs.dateFormat} onChange={e => setPrefs({ dateFormat: e.target.value as 'MDY' })}><option value="MDY">Dec 19, 2026</option><option value="DMY">19 Dec 2026</option><option value="YMD">2026 Dec 19</option></select></Field>
          <Field label="First day of week"><select className="input" value={prefs.weekStart} onChange={e => setPrefs({ weekStart: Number(e.target.value) as 0 })}><option value={1}>Monday</option><option value={0}>Sunday</option><option value={6}>Saturday</option></select></Field>
          <Field label="Base currency"><select className="input" value={prefs.baseCurrency} onChange={e => setPrefs({ baseCurrency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Work starts"><input type="time" className="input" value={prefs.workStart} onChange={e => setPrefs({ workStart: e.target.value || '09:00' })} /></Field>
          <Field label="Work ends"><input type="time" className="input" value={prefs.workEnd} onChange={e => setPrefs({ workEnd: e.target.value || '17:00' })} /></Field>
        </div>
        <Field label="Working days"><div className="flex gap-1">{[1, 2, 3, 4, 5, 6, 0].map(d => <button key={d} aria-pressed={prefs.workDays.includes(d)} onClick={() => setPrefs({ workDays: prefs.workDays.includes(d) ? prefs.workDays.filter(x => x !== d) : [...prefs.workDays, d] })} className={cx('h-8 flex-1 rounded-lg text-xs border', prefs.workDays.includes(d) ? 'bg-ink-50 text-ink-950 border-ink-50' : 'border-ink-700 text-ink-400')}>{WD_LONG[d].slice(0, 3)}</button>)}</div></Field>
      </Card>
      <Card icon={<LayoutDashboard size={15} />} title="Dashboard"><p className="text-sm text-ink-400">Show, hide and reorder widgets from the dashboard’s <b className="text-ink-200">Customize</b> button.</p><button className="btn-outline w-fit" onClick={() => nav('/')}>Open dashboard</button></Card>
      <Card icon={<Bell size={15} />} title="Notifications & reminders">
        <div className="rounded-lg bg-ink-800/50 px-3 py-2.5 text-xs text-ink-400 leading-relaxed">{perm.note} Missed reminders appear in the bell menu when you return.</div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-ink-300">Browser permission: <b className="text-ink-100">{perm.permission}</b></span>
          {perm.supported && perm.permission !== 'granted' && <button className="btn-outline !h-8" onClick={async () => { const p = await requestPermission(); setPerm(notificationSupport()); if (p === 'granted') { setPrefs({ notify: { ...prefs.notify, browser: true } }); toast('Notifications enabled') } else toast(p === 'denied' ? 'Notifications are blocked in your browser settings' : 'Permission not granted', { kind: 'err' }) }}>Allow notifications</button>}
          {perm.permission === 'denied' && <span className="text-xs text-ink-500">Blocked — change it in your browser’s site settings.</span>}
        </div>
        {[['browser', 'System notifications (when permission granted)'], ['tasks', 'Task reminders'], ['events', 'Event reminders'], ['habits', 'Habit reminders']].map(([k, l]) => <label key={k} className="flex items-center justify-between text-sm text-ink-200"><span>{l}</span><input type="checkbox" checked={prefs.notify[k as keyof typeof prefs.notify]} disabled={k === 'browser' && perm.permission !== 'granted'} onChange={e => setPrefs({ notify: { ...prefs.notify, [k]: e.target.checked } })} /></label>)}
        {perm.permission === 'granted' && <button className="btn-ghost !h-8 w-fit" onClick={async () => { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) reg.showNotification('DAYFLOW', { body: 'Test notification — reminders will look like this.', icon: import.meta.env.BASE_URL + 'icon.svg' }); else new Notification('DAYFLOW', { body: 'Test notification', icon: '/icon.svg' }) }}>Send test notification</button>}
      </Card>
      <Card icon={<Smartphone size={15} />} title="Install & sync">
        <p className="text-sm text-ink-400">Install DAYFLOW as an app: in Chrome/Edge use <b className="text-ink-200">Install app</b> in the address bar; on iPhone/iPad tap Share → <b className="text-ink-200">Add to Home Screen</b>; on Android use the browser menu → Install app.</p>
        <div className="flex items-start gap-2 text-sm text-ink-400"><Cloud size={15} className="shrink-0 mt-0.5" /><span>{CLOUD ? <>Cloud sync is on. Status: <b className="text-ink-200">{sync.state}</b>{sync.pending ? ` · ${sync.pending} pending` : ''}. Changes made offline are queued and uploaded automatically.{sync.lastSync ? ` Last synced ${new Date(sync.lastSync).toLocaleTimeString()}.` : ''}{sync.message && <span className="block mt-1 text-amber-300" data-testid="sync-message">{sync.message}</span>}</> : <>Development mode: data lives in this browser only. The public build always uses cloud accounts with sync.</>}</span></div>
        {CLOUD && failed.length > 0 && <div className="rounded-lg border border-amber-400/30 p-3 text-sm text-ink-300" data-testid="sync-failed">
          <p><b className="text-ink-100">{failed.length} change{failed.length === 1 ? '' : 's'} couldn't be saved to the cloud.</b> They are kept on this device and nothing was deleted.</p>
          <ul className="mt-2 space-y-1 text-xs text-ink-400">{failed.slice(0, 5).map(f => <li key={f.col + f.id}>{f.deleted ? 'Delete' : 'Edit'} in {f.col}: {f.error}</li>)}{failed.length > 5 && <li>…and {failed.length - 5} more</li>}</ul>
          <button className="btn-outline !h-8 mt-2" data-testid="sync-retry" disabled={retrying} onClick={async () => { setRetrying(true); const ok = await retryFailed(); setRetrying(false); toast(ok && getFailed().length === 0 ? 'All changes synced' : 'Some changes still could not be saved', { kind: ok && getFailed().length === 0 ? 'ok' : 'err' }) }}>{retrying ? 'Retrying…' : 'Retry'}</button>
        </div>}
      </Card>
      <Card icon={<Shield size={15} />} title="Privacy & security">
        <label className="flex items-center justify-between text-sm text-ink-200"><span>Hide money amounts by default</span><input type="checkbox" checked={prefs.privacy.hideAmounts} onChange={e => setPrefs({ privacy: { ...prefs.privacy, hideAmounts: e.target.checked } })} /></label>
        <p className="text-xs text-ink-500">DAYFLOW has no ads, trackers or analytics scripts. {CLOUD ? 'Cloud data is protected by row-level security: only your account can read your rows.' : 'In local mode nothing leaves this device.'}</p>
        <form className="grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-end" onSubmit={async e => { e.preventDefault(); const r = await changePassword(pw.cur, pw.next); setPwMsg(r.error ? { ok: false, t: r.error } : { ok: true, t: 'Password changed.' }); if (!r.error) setPw({ cur: '', next: '' }) }}>
          <Field label="Current password"><input type="password" autoComplete="current-password" className="input" value={pw.cur} onChange={e => setPw({ ...pw, cur: e.target.value })} data-testid="pw-current" /></Field>
          <Field label="New password"><input type="password" autoComplete="new-password" className="input" value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} /></Field>
          <button className="btn-outline" disabled={!pw.next || !pw.cur}><KeyRound size={14} />Change</button>
        </form>
        {pwMsg && <div className={cx('text-xs', pwMsg.ok ? 'text-accent' : 'text-red-400')}>{pwMsg.t}</div>}
      </Card>
      <Card icon={<Download size={15} />} title="Your data">
        <div className="flex flex-wrap gap-2">
          <button className="btn-outline" onClick={() => { flush(); download(`dayflow-export-${stamp}.json`, exportAll()); toast('Export downloaded') }} data-testid="export-json"><Download size={14} />Export everything (JSON)</button>
          <button className="btn-outline" onClick={() => { download(`dayflow-tasks-${stamp}.csv`, exportTasksCSV(), 'text/csv'); toast('CSV downloaded') }}><Download size={14} />Tasks (CSV)</button>
          <button className="btn-outline" onClick={() => fileRef.current?.click()}><Upload size={14} />Import DAYFLOW JSON</button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; const r = importAll(await f.text()); e.target.value = ''; toast(r.error ?? `Imported ${r.added} new record${r.added === 1 ? '' : 's'} (existing ones were kept)`, { kind: r.error ? 'err' : 'ok' }) }} />
        </div>
      </Card>
      <Card icon={<Trash2 size={15} className="text-red-400" />} title="Delete account">
        <p className="text-sm text-ink-400">Permanently deletes your account and every task, project, note, habit, goal and transaction{CLOUD ? ' from the cloud and this device' : ' stored on this device'}. This cannot be undone — export your data first.</p>
        <button className="btn-danger w-fit" onClick={async () => {
          const v = await confirmDialog({ title: 'Delete your account permanently?', body: <>All of your data will be erased. Type-free confirmation: press <b>Delete forever</b> to continue.</>, confirm: 'Delete forever', danger: true }); if (!v) return
          const r = await deleteAccount(); if (r.error) toast(r.error, { kind: 'err' }); else { toast('Account deleted'); nav('/signup') }
        }} data-testid="delete-account">Delete account…</button>
      </Card>
      <button className="btn-ghost w-fit" onClick={async () => { if (await signOutFlow()) nav('/login') }} data-testid="settings-signout">Sign out…</button>
    </div>
  </>
}
