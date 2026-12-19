import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ArrowRight } from 'lucide-react'
import { useStore, usePrefs, setPrefs, setProfile, tx } from '../lib/store'
import { updateLocalAccountName } from '../lib/auth'
import { newProjectDefaults, PROJECT_COLORS } from '../lib/actions'
import { TIMEZONES } from '../components/EventEditor'
import { Logo } from '../components/Logo'
import { cx } from '../lib/util'

const GOALS = ['Stay on top of tasks', 'Plan my week', 'Build better habits', 'Manage money', 'Study effectively', 'Ship work projects', 'Keep organized notes', 'Reach long-term goals']
const CATS = [['Work', 'briefcase'], ['Personal', 'home'], ['Health', 'fitness'], ['Study', 'school'], ['Finance', 'money'], ['Family', 'people'], ['Side project', 'rocket'], ['Travel', 'travel']]

export function Onboarding() {
  const prefs = usePrefs(); const profile = useStore(s => s.profile); const projects = useStore(s => s.data.projects); const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [f, setF] = useState({ name: profile?.name ?? '', goals: [] as string[], workStart: prefs.workStart, workEnd: prefs.workEnd, timezone: prefs.timezone, weekStart: prefs.weekStart, theme: prefs.theme, cats: [] as string[] })
  const toggle = (k: 'goals' | 'cats', v: string) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter(x => x !== v) : [...f[k], v] })
  function finish(skip = false) {
    if (!skip) {
      if (f.name.trim()) { setProfile({ name: f.name.trim() }); updateLocalAccountName(f.name.trim()) }
      setPrefs({ workStart: f.workStart, workEnd: f.workEnd, timezone: f.timezone, weekStart: f.weekStart, theme: f.theme, goalsText: f.goals, categoriesText: f.cats, onboarded: true })
      const missing = f.cats.filter(c => !projects.some(p => p.name === c))
      if (missing.length) tx('Created life categories', t => missing.forEach((c, i) => t.insert('projects', newProjectDefaults({ name: c, icon: CATS.find(x => x[0] === c)?.[1] ?? 'circle', color: PROJECT_COLORS[i % PROJECT_COLORS.length], order: i + 1 }))))
    } else setPrefs({ onboarded: true })
    nav('/')
  }
  const steps = [
    <div key="0" className="space-y-4"><h2 className="h-display text-2xl">What should we call you?</h2><input autoFocus className="input !h-11 text-base" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Your name" aria-label="Display name" /></div>,
    <div key="1" className="space-y-4"><h2 className="h-display text-2xl">What do you want DAYFLOW to help with?</h2><p className="text-sm text-ink-400">Pick any — this just shapes your setup.</p><div className="grid grid-cols-2 gap-2">{GOALS.map(g => <button key={g} onClick={() => toggle('goals', g)} aria-pressed={f.goals.includes(g)} className={cx('text-left text-sm rounded-xl border px-3 py-3 flex items-center justify-between gap-2', f.goals.includes(g) ? 'border-ink-300 bg-ink-800 text-ink-50' : 'border-ink-800 text-ink-300 hover:border-ink-600')}>{g}{f.goals.includes(g) && <Check size={14} />}</button>)}</div></div>,
    <div key="2" className="space-y-4"><h2 className="h-display text-2xl">Your working rhythm</h2>
      <div className="grid grid-cols-2 gap-3"><label><span className="label">Start</span><input type="time" className="input" value={f.workStart} onChange={e => setF({ ...f, workStart: e.target.value })} /></label><label><span className="label">End</span><input type="time" className="input" value={f.workEnd} onChange={e => setF({ ...f, workEnd: e.target.value })} /></label></div>
      <label className="block"><span className="label">Time zone</span><select className="input" value={f.timezone} onChange={e => setF({ ...f, timezone: e.target.value })}>{(TIMEZONES.includes(f.timezone) ? TIMEZONES : [f.timezone, ...TIMEZONES]).map(z => <option key={z}>{z}</option>)}</select></label>
      <label className="block"><span className="label">First day of the week</span><select className="input" value={f.weekStart} onChange={e => setF({ ...f, weekStart: Number(e.target.value) as 0 })}><option value={1}>Monday</option><option value={0}>Sunday</option><option value={6}>Saturday</option></select></label>
      <div><span className="label">Theme</span><div className="grid grid-cols-3 gap-2">{(['dark', 'light', 'system'] as const).map(t => <button key={t} aria-pressed={f.theme === t} onClick={() => { setF({ ...f, theme: t }); setPrefs({ theme: t }) }} className={cx('h-10 rounded-lg border text-sm capitalize', f.theme === t ? 'border-ink-300 text-ink-50 bg-ink-800' : 'border-ink-800 text-ink-400')}>{t}</button>)}</div></div></div>,
    <div key="3" className="space-y-4"><h2 className="h-display text-2xl">Main areas of your life</h2><p className="text-sm text-ink-400">Each one becomes a project you can rename, recolor or delete later.</p><div className="grid grid-cols-2 gap-2">{CATS.map(([c]) => <button key={c} onClick={() => toggle('cats', c)} aria-pressed={f.cats.includes(c)} className={cx('text-left text-sm rounded-xl border px-3 py-3 flex items-center justify-between', f.cats.includes(c) ? 'border-ink-300 bg-ink-800 text-ink-50' : 'border-ink-800 text-ink-300 hover:border-ink-600')}>{c}{f.cats.includes(c) && <Check size={14} />}</button>)}</div></div>,
  ]
  return <div className="min-h-full flex flex-col items-center justify-center p-6">
    <div className="w-full max-w-lg">
      <div className="flex items-center justify-between mb-10"><Logo /><button className="text-sm text-ink-500 hover:text-ink-200" onClick={() => finish(true)} data-testid="skip-onboarding">Skip for now</button></div>
      <div className="flex gap-1.5 mb-8">{steps.map((_, i) => <div key={i} className={cx('h-1 flex-1 rounded-full', i <= step ? 'bg-ink-50' : 'bg-ink-800')} />)}</div>
      <div className="anim-rise" key={step}>{steps[step]}</div>
      <div className="flex justify-between mt-10"><button className="btn-ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
        {step < steps.length - 1 ? <button className="btn-primary" onClick={() => setStep(step + 1)}>Continue<ArrowRight size={15} /></button> : <button className="btn-primary" onClick={() => finish()} data-testid="finish-onboarding">Finish setup<Check size={15} /></button>}</div>
    </div>
  </div>
}
