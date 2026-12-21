import { useState, useMemo } from 'react'
import { Repeat2, Plus, Flame, Trophy, MoreHorizontal, Pencil, Pause, Play, Archive, Trash2, Check, ArchiveRestore, Bell } from 'lucide-react'
import { Habit } from '../lib/types'
import { useData, usePrefs } from '../lib/store'
import { saveHabit, deleteHabit, toggleHabit, PROJECT_COLORS } from '../lib/actions'
import { habitStats, isScheduled, useToday } from '../lib/selectors'
import { addDays, WD_SHORT, startOfWeek, weekday, formatDate, formatTime } from '../lib/dates'
import { cx } from '../lib/util'
import { PageHeader, Empty, Modal, Field, ColorDots, Menu, MenuItem, MenuSep, confirmDialog, toast, Segmented, StatTile } from '../components/ui'
import { BarSeries } from '../components/charts'

export function HabitsPage() {
  const habits = useData('habits'), logs = useData('habitLogs'); const today = useToday(); const prefs = usePrefs()
  const [edit, setEdit] = useState<Partial<Habit> | null>(null)
  const [show, setShow] = useState<'active' | 'archived'>('active')
  const [detail, setDetail] = useState<string | null>(null)
  const list = habits.filter(h => show === 'archived' ? h.archived : !h.archived)
  const ws = startOfWeek(today, prefs.weekStart); const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i))
  const dueToday = habits.filter(h => !h.archived && !h.paused && isScheduled(h, today))
  const doneToday = dueToday.filter(h => logs.some(l => l.habitId === h.id && l.date === today)).length
  return <><PageHeader icon={<Repeat2 size={24} className="text-ink-400" />} title="Habits" subtitle={dueToday.length ? `${doneToday} of ${dueToday.length} done today` : 'Build routines that stick.'}
    actions={<><Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]} /><button className="btn-primary" onClick={() => setEdit({})} data-testid="new-habit"><Plus size={15} />New habit</button></>} />
    {!list.length ? <Empty icon={<Repeat2 size={20} />} title={show === 'archived' ? 'No archived habits' : 'No habits yet'} body="Track anything you want to do regularly — daily, on chosen days, or a number of times per week." action={show === 'active' && <button className="btn-primary" onClick={() => setEdit({})}>Create a habit</button>} /> :
      <div className="card !rounded-xl overflow-hidden">
        <div className="hidden sm:grid grid-cols-[1fr_repeat(7,40px)_90px_40px] gap-1 items-center px-4 py-2 border-b border-ink-800 text-[10px] uppercase tracking-wider text-ink-500">
          <span>Habit</span>{week.map(d => <span key={d} className={cx('text-center', d === today && 'text-ink-100')}>{WD_SHORT[weekday(d)].slice(0, 2)}<br />{Number(d.slice(8))}</span>)}<span className="text-center">Streak</span><span />
        </div>
        {list.map(h => { const st = habitStats(h, logs, today, prefs.weekStart); return <div key={h.id} className={cx('grid grid-cols-[1fr_40px] sm:grid-cols-[1fr_repeat(7,40px)_90px_40px] gap-1 items-center px-4 py-3 border-b border-ink-800/60', h.paused && 'opacity-60')} data-testid="habit-row">
          <button className="text-left min-w-0" onClick={() => setDetail(h.id)}>
            <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: h.color }} /><span className="text-sm text-ink-100 truncate">{h.name}</span>{h.paused && <span className="chip">Paused</span>}</div>
            <div className="text-[11px] text-ink-500 mt-0.5 pl-[18px]">{scheduleText(h)}{h.reminderTime && <> · <Bell size={10} className="inline" /> {formatTime(h.reminderTime)}</>}{h.schedule.type === 'weekly' && ` · ${st.thisWeek}/${st.target} this week`}</div>
            <div className="flex sm:hidden gap-1 mt-2 pl-[18px]">{week.map(d => <DayDot key={d} h={h} d={d} today={today} small />)}</div>
          </button>
          {week.map(d => <div key={d} className="hidden sm:flex justify-center"><DayDot h={h} d={d} today={today} /></div>)}
          <div className="hidden sm:flex flex-col items-center text-xs"><span className="flex items-center gap-1 text-ink-100 tabular-nums"><Flame size={13} className={st.streak ? 'text-accent' : 'text-ink-500'} />{st.streak}</span><span className="text-[10px] text-ink-500">{st.unit === 'week' ? 'weeks' : 'days'}</span></div>
          <Menu label="Habit actions" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Actions for ${h.name}`}><MoreHorizontal size={15} /></button>}>{c => <>
            <MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setEdit(h) }}>Edit</MenuItem>
            <MenuItem icon={h.paused ? <Play size={14} /> : <Pause size={14} />} onClick={() => { c(); saveHabit({ ...h, paused: !h.paused }); toast(h.paused ? 'Habit resumed' : 'Habit paused — streak reminders stop', { undo: true }) }}>{h.paused ? 'Resume' : 'Pause'}</MenuItem>
            <MenuItem icon={h.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />} onClick={() => { c(); saveHabit({ ...h, archived: !h.archived }); toast(h.archived ? 'Habit restored' : 'Habit archived (history kept)', { undo: true }) }}>{h.archived ? 'Unarchive' : 'Archive'}</MenuItem>
            <MenuSep /><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); if (await confirmDialog({ title: `Delete “${h.name}”?`, body: `This permanently removes the habit and its ${st.total} check-in${st.total === 1 ? '' : 's'}. Archive it instead to keep the history.`, confirm: 'Delete', danger: true })) { deleteHabit(h.id); toast('Habit deleted', { undo: true }) } }}>Delete</MenuItem></>}</Menu>
        </div> })}
      </div>}
    {edit && <HabitEditor h={edit} onClose={() => setEdit(null)} />}
    {detail && habits.find(h => h.id === detail) && <HabitDetail h={habits.find(h => h.id === detail)!} onClose={() => setDetail(null)} />}
  </>
}
const scheduleText = (h: Habit) => h.schedule.type === 'daily' ? 'Every day' : h.schedule.type === 'weekdays' ? 'Weekdays' : h.schedule.type === 'weekly' ? `${h.schedule.timesPerWeek}× per week` : h.schedule.days.sort().map(d => WD_SHORT[d]).join(', ')

function DayDot({ h, d, today, small }: { h: Habit; d: string; today: string; small?: boolean }) {
  const logs = useData('habitLogs')
  const done = logs.some(l => l.habitId === h.id && l.date === d)
  const sched = isScheduled(h, d); const future = d > today
  return <button disabled={future || d < h.startDate} onClick={() => toggleHabit(h.id, d)} aria-pressed={done} aria-label={`${h.name} on ${d}: ${done ? 'done' : 'not done'}`}
    className={cx('rounded-full flex items-center justify-center transition-all border', small ? 'h-7 w-7' : 'h-8 w-8', done ? 'border-transparent text-ink-950' : sched && !future ? 'border-ink-600 hover:border-ink-300' : 'border-ink-800 border-dashed', future && 'opacity-30', d === today && !done && 'ring-1 ring-ink-400')}
    style={done ? { background: h.color } : undefined}>{done && <Check size={14} strokeWidth={3} />}</button>
}

function HabitEditor({ h, onClose }: { h: Partial<Habit>; onClose: () => void }) {
  const today = useToday()
  const [f, setF] = useState({ name: h.name ?? '', description: h.description ?? '', color: h.color ?? PROJECT_COLORS[0], type: h.schedule?.type ?? 'daily', days: h.schedule?.days ?? [1, 3, 5], times: h.schedule?.timesPerWeek ?? 3, reminderTime: h.reminderTime ?? '', startDate: h.startDate ?? today })
  const [err, setErr] = useState('')
  function save() {
    if (!f.name.trim()) { setErr('Name the habit.'); return }
    if (f.type === 'custom' && !f.days.length) { setErr('Pick at least one day.'); return }
    saveHabit({ ...(h.id ? h : {}), id: h.id, name: f.name.trim(), description: f.description, color: f.color, schedule: { type: f.type, days: f.days, timesPerWeek: Math.max(1, Math.min(7, f.times)) }, reminderTime: f.reminderTime || null, startDate: f.startDate })
    toast(h.id ? 'Habit saved' : 'Habit created'); onClose()
  }
  return <Modal open onClose={onClose} title={h.id ? 'Edit habit' : 'New habit'} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save} data-testid="habit-save">Save</button></>}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); save() }}>
      <Field label="Name" error={err}><input className="input" autoFocus value={f.name} onChange={e => { setF({ ...f, name: e.target.value }); setErr('') }} placeholder="e.g. Read 20 pages" data-testid="habit-name" /></Field>
      <Field label="Description"><input className="input" value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="Schedule"><select className="input" value={f.type} onChange={e => setF({ ...f, type: e.target.value as Habit['schedule']['type'] })}><option value="daily">Every day</option><option value="weekdays">Weekdays (Mon–Fri)</option><option value="custom">Specific days</option><option value="weekly">Times per week</option></select></Field>
      {f.type === 'custom' && <div className="flex gap-1">{[1, 2, 3, 4, 5, 6, 0].map(d => <button type="button" key={d} aria-pressed={f.days.includes(d)} onClick={() => setF({ ...f, days: f.days.includes(d) ? f.days.filter(x => x !== d) : [...f.days, d] })} className={cx('h-8 flex-1 rounded-lg text-xs border', f.days.includes(d) ? 'bg-ink-50 text-ink-950 border-ink-50' : 'border-ink-700 text-ink-400')}>{WD_SHORT[d]}</button>)}</div>}
      {f.type === 'weekly' && <Field label="Times per week"><input type="number" min={1} max={7} className="input" value={f.times} onChange={e => setF({ ...f, times: Number(e.target.value) })} /></Field>}
      <div className="grid grid-cols-2 gap-3"><Field label="Reminder time" hint="Optional"><input type="time" className="input" value={f.reminderTime} onChange={e => setF({ ...f, reminderTime: e.target.value })} /></Field><Field label="Start date"><input type="date" className="input" value={f.startDate} onChange={e => setF({ ...f, startDate: e.target.value || today })} /></Field></div>
      <Field label="Color"><ColorDots colors={PROJECT_COLORS} value={f.color} onChange={color => setF({ ...f, color })} /></Field>
    </form>
  </Modal>
}

function HabitDetail({ h, onClose }: { h: Habit; onClose: () => void }) {
  const logs = useData('habitLogs'); const today = useToday(); const prefs = usePrefs()
  const st = habitStats(h, logs, today, prefs.weekStart)
  const done = useMemo(() => new Set(logs.filter(l => l.habitId === h.id).map(l => l.date)), [logs, h.id])
  const start = startOfWeek(addDays(today, -7 * 25), prefs.weekStart)
  const weeks = Array.from({ length: 26 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)))
  const monthly = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - (11 - i), 1)); const k = d.toISOString().slice(0, 7); return { m: d.toLocaleString(undefined, { month: 'short', timeZone: 'UTC' }), n: [...done].filter(x => x.startsWith(k)).length } })
  return <Modal open onClose={onClose} title={h.name} wide>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
      <StatTile label="Current streak" value={<span className="flex items-center gap-1.5"><Flame size={18} className="text-accent" />{st.streak}</span>} sub={st.unit === 'week' ? 'weeks' : 'scheduled days'} />
      <StatTile label="Best streak" value={<span className="flex items-center gap-1.5"><Trophy size={18} className="text-ink-400" />{st.best}</span>} sub={st.unit === 'week' ? 'weeks' : 'days'} />
      <StatTile label="Last 30 days" value={`${st.rate}%`} sub="of scheduled" />
      <StatTile label="Total check-ins" value={st.total} sub={`since ${formatDate(h.startDate, prefs.dateFormat)}`} />
    </div>
    <div className="label">Last 26 weeks — tap a day to toggle</div>
    <div className="flex gap-[3px] overflow-x-auto pb-2">{weeks.map((w, i) => <div key={i} className="flex flex-col gap-[3px]">{w.map(d => <button key={d} disabled={d > today || d < h.startDate} onClick={() => toggleHabit(h.id, d)} title={`${d}${done.has(d) ? ' ✓' : ''}`} aria-label={`${d} ${done.has(d) ? 'done' : 'not done'}`}
      className={cx('h-3.5 w-3.5 rounded-[3px]', d > today ? 'bg-transparent' : !isScheduled(h, d) && h.schedule.type !== 'weekly' ? 'bg-ink-900' : 'bg-ink-800', d === today && 'ring-1 ring-ink-400')} style={done.has(d) ? { background: h.color } : undefined} />)}</div>)}</div>
    <div className="label mt-6">Check-ins per month</div>
    <BarSeries data={monthly} x="m" y="n" name="Check-ins" height={180} />
    {h.description && <p className="text-sm text-ink-400 mt-4">{h.description}</p>}
  </Modal>
}
