import { useState } from 'react'
import { Recurrence } from '../lib/types'
import { describeRecurrence } from '../lib/recur'
import { parseQuickAdd } from '../lib/nlp'
import { WD_SHORT } from '../lib/dates'
import { cx } from '../lib/util'

const PRESETS: { label: string; r: Recurrence | null }[] = [
  { label: 'Does not repeat', r: null }, { label: 'Every day', r: { freq: 'day', interval: 1 } },
  { label: 'Every weekday', r: { freq: 'week', interval: 1, byWeekday: [1, 2, 3, 4, 5] } }, { label: 'Every week', r: { freq: 'week', interval: 1 } },
  { label: 'Every 2 weeks', r: { freq: 'week', interval: 2 } }, { label: 'Every month', r: { freq: 'month', interval: 1 } }, { label: 'Every year', r: { freq: 'year', interval: 1 } },
]
export function RecurrenceEditor({ value, onChange }: { value: Recurrence | null; onChange: (r: Recurrence | null) => void }) {
  const [nl, setNl] = useState(''); const [err, setErr] = useState('')
  const r = value
  const set = (p: Partial<Recurrence>) => onChange({ ...(r ?? { freq: 'week', interval: 1 }), ...p })
  return <div className="space-y-3 rounded-xl border border-ink-800 p-3">
    <div className="flex flex-wrap gap-1.5">{PRESETS.map(p => <button key={p.label} type="button" className={cx('chip !h-7 !px-2.5 hover:border-ink-500', describeRecurrence(p.r) === describeRecurrence(r) && '!border-accent !text-accent')} onClick={() => onChange(p.r)}>{p.label}</button>)}</div>
    <div className="flex gap-2"><input className="input" placeholder='Type a schedule: "every other friday", "every month on the 15th"' value={nl} onChange={e => { setNl(e.target.value); setErr('') }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply() } }} aria-label="Schedule in words" /><button type="button" className="btn-outline" onClick={apply}>Set</button></div>
    {err && <div className="text-xs text-red-400">{err}</div>}
    {r && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
      <label className="col-span-1"><span className="label">Every</span><input type="number" min={1} max={365} className="input" value={r.interval} onChange={e => set({ interval: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} /></label>
      <label className="col-span-1"><span className="label">Unit</span><select className="input" value={r.freq} onChange={e => set({ freq: e.target.value as Recurrence['freq'], byWeekday: undefined, monthDay: undefined })}><option value="day">day(s)</option><option value="week">week(s)</option><option value="month">month(s)</option><option value="year">year(s)</option></select></label>
      <label className="col-span-2"><span className="label">Ends</span><input type="date" className="input" value={r.until ?? ''} onChange={e => set({ until: e.target.value || undefined })} aria-label="End date (optional)" /></label>
      {r.freq === 'week' && <div className="col-span-full"><span className="label">On</span><div className="flex gap-1">{[1, 2, 3, 4, 5, 6, 0].map(d => <button type="button" key={d} aria-pressed={r.byWeekday?.includes(d) ?? false} className={cx('h-8 flex-1 rounded-lg text-xs border', r.byWeekday?.includes(d) ? 'bg-ink-50 text-ink-950 border-ink-50' : 'border-ink-700 text-ink-400')} onClick={() => { const cur = r.byWeekday ?? []; set({ byWeekday: cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d] }) }}>{WD_SHORT[d]}</button>)}</div></div>}
      {r.freq === 'month' && <label className="col-span-2"><span className="label">Day of month</span><select className="input" value={r.monthDay ?? ''} onChange={e => set({ monthDay: e.target.value ? Number(e.target.value) : undefined })}><option value="">Same as due date</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}<option value={-1}>Last day</option></select></label>}
      <label className="col-span-full flex items-center gap-2 text-sm text-ink-300"><input type="checkbox" checked={!!r.afterCompletion} onChange={e => set({ afterCompletion: e.target.checked })} />Count from the completion date (instead of the fixed schedule)</label>
    </div>}
    <div className="text-xs text-ink-500">{describeRecurrence(r)}</div>
  </div>
  function apply() {
    const p = parseQuickAdd(nl.startsWith('every') || /daily|weekly|monthly|yearly/.test(nl) ? nl : 'every ' + nl, { today: '2000-01-01', projects: [], labels: [] })
    if (p.recurrence) { onChange(p.recurrence); setNl('') } else setErr('Couldn’t understand that schedule. Try “every 2 weeks on mon, thu”.')
  }
}
