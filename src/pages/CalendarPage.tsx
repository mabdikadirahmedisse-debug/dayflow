import { useMemo, useState, useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, Plus, Search, CalendarDays, MapPin } from 'lucide-react'
import { useData, usePrefs } from '../lib/store'
import { useToday } from '../lib/selectors'
import { calendarItems, coversDay, CalItem } from '../lib/calendar'
import { addDays, startOfWeek, monthStart, addMonths, parseYMD, MONTHS, WD_SHORT, WD_LONG, weekday, formatTime, formatDate, timeToMin, fmtYMD, daysInMonth, relativeDay, nowTimeIn } from '../lib/dates'
import { updateTask } from '../lib/actions'
import { openEvent, openTask, openQuickAdd } from '../lib/ui'
import { cx } from '../lib/util'
import { completeWithToast } from '../components/TaskItem'
import { PageHeader, Segmented, Check3, PRIORITY_COLOR, toast, Empty } from '../components/ui'
import { kv } from '../lib/kv'

type V = 'day' | 'week' | 'month' | 'year' | 'agenda'
const HOUR = 48

export function CalendarPage() {
  const events = useData('events'), tasks = useData('tasks'); const prefs = usePrefs(); const today = useToday()
  const [view, setView] = useState<V>(() => (kv.get('dayflow:calview') as V) || (window.innerWidth < 768 ? 'agenda' : 'week'))
  const [cursor, setCursor] = useState(today)
  const [q, setQ] = useState('')
  useEffect(() => kv.set('dayflow:calview', view), [view])
  const range = useMemo((): [string, string] => {
    if (view === 'day') return [cursor, cursor]
    if (view === 'week') { const s = startOfWeek(cursor, prefs.weekStart); return [s, addDays(s, 6)] }
    if (view === 'month') { const s = startOfWeek(monthStart(cursor), prefs.weekStart); return [s, addDays(s, 41)] }
    if (view === 'year') return [cursor.slice(0, 4) + '-01-01', cursor.slice(0, 4) + '-12-31']
    return [cursor, addDays(cursor, q ? 365 : 60)]
  }, [view, cursor, prefs.weekStart, q])
  const items = useMemo(() => calendarItems(events, tasks.filter(t => !t.parentId || t.dueDate), range[0], range[1], prefs.timezone, q), [events, tasks, range, prefs.timezone, q])
  const step = (n: number) => setCursor(c => view === 'day' ? addDays(c, n) : view === 'week' ? addDays(c, 7 * n) : view === 'month' ? addMonths(monthStart(c), n) : view === 'year' ? addMonths(c, 12 * n) : addDays(c, 30 * n))
  const [y, m] = parseYMD(cursor)
  const title = view === 'day' ? `${WD_LONG[weekday(cursor)]}, ${formatDate(cursor, prefs.dateFormat)}` : view === 'week' ? `${formatDate(range[0], prefs.dateFormat, false)} – ${formatDate(range[1], prefs.dateFormat)}` : view === 'month' ? `${MONTHS[m - 1]} ${y}` : view === 'year' ? String(y) : 'Agenda'
  const open = (i: CalItem) => i.kind === 'task' ? openTask(i.id) : openEvent({ id: i.id, date: i.occurrence })

  return <>
    <PageHeader icon={<CalendarDays size={24} className="text-ink-400" />} title="Calendar" subtitle={`Events and dated tasks · ${prefs.timezone}`} actions={<button className="btn-primary" onClick={() => openEvent({ date: cursor })} data-testid="new-event"><Plus size={15} />Event</button>} />
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <div className="flex items-center gap-1"><button className="btn-icon" onClick={() => step(-1)} aria-label="Previous"><ChevronLeft size={16} /></button><button className="btn-outline !h-8 text-xs" onClick={() => setCursor(today)}>Today</button><button className="btn-icon" onClick={() => step(1)} aria-label="Next"><ChevronRight size={16} /></button></div>
      <div className="text-base font-semibold text-ink-50 mr-auto">{title}</div>
      <div className="relative"><Search size={13} className="absolute left-2.5 top-2.5 text-ink-500" /><input className="input !h-8 !pl-8 !w-44 text-xs" placeholder="Search calendar" value={q} onChange={e => setQ(e.target.value)} aria-label="Search calendar" /></div>
      <Segmented label="Calendar view" value={view} onChange={setView} options={(['day', 'week', 'month', 'year', 'agenda'] as V[]).map(v => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} />
    </div>
    {view === 'month' && <MonthGrid cursor={cursor} start={range[0]} items={items} today={today} onOpen={open} onDay={d => { setCursor(d); setView('day') }} />}
    {(view === 'week' || view === 'day') && <TimeGrid days={view === 'day' ? [cursor] : Array.from({ length: 7 }, (_, i) => addDays(range[0], i))} items={items} today={today} onOpen={open} nowTime={nowTimeIn(prefs.timezone)} />}
    {view === 'year' && <YearView year={y} items={items} today={today} onDay={d => { setCursor(d); setView('day') }} />}
    {view === 'agenda' && <Agenda items={items} today={today} onOpen={open} q={q} />}
  </>
}

function ItemChip({ i, onOpen, compact }: { i: CalItem; onOpen: (i: CalItem) => void; compact?: boolean }) {
  const tasks = useData('tasks')
  if (i.kind === 'task') { const t = tasks.find(x => x.id === i.id)
    return <div draggable onDragStart={e => e.dataTransfer.setData('text/plain', i.id)} className={cx('flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] bg-ink-800/80 hover:bg-ink-700 cursor-pointer', i.done && 'opacity-50')} onClick={() => onOpen(i)}>
      {t && <Check3 checked={t.completed} priority={t.priority} onChange={() => completeWithToast(t)} label={`Complete ${t.title}`} size={12} />}<span className={cx('truncate', i.done && 'line-through')}>{!compact && i.start && <span className="text-ink-500">{formatTime(i.start).replace(':00', '')} </span>}{i.title}</span></div> }
  return <button onClick={() => onOpen(i)} className="w-full text-left truncate rounded px-1.5 py-0.5 text-[11px] text-ink-950 font-medium hover:brightness-110" style={{ background: i.color }}>{!compact && i.start && <span className="opacity-70">{formatTime(i.start).replace(':00', '')} </span>}{i.title}</button>
}

function MonthGrid({ cursor, start, items, today, onOpen, onDay }: { cursor: string; start: string; items: CalItem[]; today: string; onOpen: (i: CalItem) => void; onDay: (d: string) => void }) {
  const prefs = usePrefs()
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))
  return <div>
    <div className="grid grid-cols-7 text-[11px] uppercase tracking-widest text-ink-500 mb-1">{Array.from({ length: 7 }, (_, i) => <div key={i} className="px-2 py-1">{WD_SHORT[(prefs.weekStart + i) % 7]}</div>)}</div>
    <div className="grid grid-cols-7 border-l border-t border-ink-800 rounded-lg overflow-hidden">
      {days.map(d => { const its = items.filter(i => coversDay(i, d)); return <div key={d} className={cx('min-h-[96px] md:min-h-[118px] border-r border-b border-ink-800 p-1', d.slice(0, 7) !== cursor.slice(0, 7) && 'bg-ink-900/40')}
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) { updateTask(id, { dueDate: d }, 'Task rescheduled'); toast(`Moved to ${relativeDay(d, today, prefs.dateFormat)}`, { undo: true }) } }}
        onDoubleClick={() => openEvent({ date: d })}>
        <div className="flex justify-between items-center mb-1"><button className={cx('text-xs h-6 w-6 rounded-full', d === today ? 'bg-ink-50 text-ink-950 font-semibold' : 'text-ink-400 hover:bg-ink-800')} onClick={() => onDay(d)} aria-label={`Open ${d}`}>{Number(d.slice(8))}</button>
          <button className="text-ink-500 hover:text-ink-200 opacity-0 hover:opacity-100 focus:opacity-100" onClick={() => openEvent({ date: d })} aria-label={`New event on ${d}`}><Plus size={12} /></button></div>
        <div className="space-y-0.5">{its.slice(0, 4).map(i => <ItemChip key={i.key} i={i} onOpen={onOpen} />)}{its.length > 4 && <button className="text-[10px] text-ink-500 px-1 hover:text-ink-200" onClick={() => onDay(d)}>+{its.length - 4} more</button>}</div>
      </div> })}
    </div>
    <p className="text-[11px] text-ink-500 mt-2">Double-click a day to add an event · drag tasks between days to reschedule.</p>
  </div>
}

function layoutColumns(its: CalItem[]) {
  const timed = its.map(i => ({ i, s: timeToMin(i.start!), e: i.end ? Math.max(timeToMin(i.end), timeToMin(i.start!) + 20) : timeToMin(i.start!) + 30 })).sort((a, b) => a.s - b.s)
  const cols: number[] = []; const out: { i: CalItem; s: number; e: number; col: number; cols: number }[] = []
  let group: typeof out = []
  for (const t of timed) {
    if (group.length && t.s >= Math.max(...group.map(g => g.e))) { const n = Math.max(...group.map(g => g.col)) + 1; group.forEach(g => g.cols = n); group = []; cols.length = 0 }
    let c = cols.findIndex(end => end <= t.s); if (c < 0) { c = cols.length; cols.push(t.e) } else cols[c] = t.e
    const o = { ...t, col: c, cols: 1 }; out.push(o); group.push(o)
  }
  if (group.length) { const n = Math.max(...group.map(g => g.col)) + 1; group.forEach(g => g.cols = n) }
  return out
}
function TimeGrid({ days, items, today, onOpen, nowTime }: { days: string[]; items: CalItem[]; today: string; onOpen: (i: CalItem) => void; nowTime: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.scrollTo({ top: HOUR * 7.5 }) }, [])
  const prefs = usePrefs()
  return <div className="card !rounded-xl overflow-hidden">
    <div className="grid border-b border-ink-800" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)` }}>
      <div />{days.map(d => <div key={d} className="px-2 py-2 border-l border-ink-800 text-center"><div className="text-[10px] uppercase tracking-widest text-ink-500">{WD_SHORT[weekday(d)]}</div><div className={cx('text-sm mx-auto h-7 w-7 leading-7 rounded-full', d === today ? 'bg-ink-50 text-ink-950 font-semibold' : 'text-ink-200')}>{Number(d.slice(8))}</div></div>)}
      <div className="text-[10px] text-ink-500 px-1 py-1 text-right">all-day</div>
      {days.map(d => <div key={d} className="border-l border-ink-800 p-1 space-y-0.5 min-h-[30px]" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) { updateTask(id, { dueDate: d, dueTime: null }, 'Task rescheduled'); toast('Task rescheduled', { undo: true }) } }}>{items.filter(i => i.allDay && coversDay(i, d)).map(i => <ItemChip key={i.key} i={i} onOpen={onOpen} />)}</div>)}
    </div>
    <div ref={ref} className="overflow-y-auto max-h-[64vh] relative">
      <div className="grid relative" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)`, height: HOUR * 24 }}>
        <div className="relative">{Array.from({ length: 24 }, (_, h) => <div key={h} className="absolute right-1.5 text-[10px] text-ink-500 -translate-y-1/2" style={{ top: h * HOUR }}>{h === 0 ? '' : formatTime(`${String(h).padStart(2, '0')}:00`).replace(':00', '')}</div>)}</div>
        {days.map(d => <div key={d} className="relative border-l border-ink-800"
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (!id) return; const r = e.currentTarget.getBoundingClientRect(); const mins = Math.max(0, Math.min(1425, Math.round(((e.clientY - r.top) / HOUR) * 4) * 15)); updateTask(id, { dueDate: d, dueTime: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` }, 'Task rescheduled'); toast('Task rescheduled', { undo: true }) }}
          onClick={e => { if (e.target !== e.currentTarget) return; const r = e.currentTarget.getBoundingClientRect(); const mins = Math.floor(((e.clientY - r.top) / HOUR) * 2) * 30; openEvent({ date: d, time: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` }) }}>
          {Array.from({ length: 24 }, (_, h) => <div key={h} className="absolute inset-x-0 border-t border-ink-800/70 pointer-events-none" style={{ top: h * HOUR }} />)}
          {d === today && <div className="absolute inset-x-0 z-10 pointer-events-none" style={{ top: (timeToMin(nowTime) / 60) * HOUR }}><div className="h-px bg-accent" /><div className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-accent" /></div>}
          {layoutColumns(items.filter(i => !i.allDay && i.start && i.date === d)).map(({ i, s, e, col, cols }) => <button key={i.key} onClick={() => onOpen(i)} draggable={i.kind === 'task'} onDragStart={ev => ev.dataTransfer.setData('text/plain', i.id)}
            className={cx('absolute rounded-md px-1.5 py-1 text-left overflow-hidden text-[11px] leading-tight border', i.kind === 'event' ? 'text-ink-950 border-transparent' : 'bg-ink-800 border-ink-600 text-ink-100', i.done && 'opacity-50 line-through')}
            style={{ top: (s / 60) * HOUR + 1, height: Math.max(20, ((e - s) / 60) * HOUR - 2), left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`, background: i.kind === 'event' ? i.color : undefined, borderLeftColor: i.kind === 'task' ? PRIORITY_COLOR[(i.priority ?? 4) as 1] : undefined, borderLeftWidth: i.kind === 'task' ? 3 : undefined }}>
            <div className="font-medium truncate">{i.title}</div><div className="opacity-70">{formatTime(i.start!)}{i.end && ` – ${formatTime(i.end)}`}</div>
          </button>)}
        </div>)}
      </div>
    </div>
    <p className="text-[11px] text-ink-500 px-3 py-2 border-t border-ink-800">Click an empty slot to add an event · drag tasks to a time to schedule them · times shown in {prefs.timezone}</p>
  </div>
}

function YearView({ year, items, today, onDay }: { year: number; items: CalItem[]; today: string; onDay: (d: string) => void }) {
  const prefs = usePrefs()
  const count = useMemo(() => { const c: Record<string, number> = {}; for (const i of items) c[i.date] = (c[i.date] ?? 0) + 1; return c }, [items])
  return <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{MONTHS.map((mn, mi) => {
    const first = fmtYMD(year, mi + 1, 1); const pad = (weekday(first) - prefs.weekStart + 7) % 7; const n = daysInMonth(year, mi + 1)
    return <div key={mn} className="card !rounded-xl p-3"><div className="text-sm font-semibold text-ink-100 mb-2">{mn}</div>
      <div className="grid grid-cols-7 gap-0.5 text-center">{Array.from({ length: 7 }, (_, i) => <div key={'h' + i} className="text-[9px] text-ink-500">{WD_SHORT[(prefs.weekStart + i) % 7][0]}</div>)}
        {Array.from({ length: pad }, (_, i) => <div key={'p' + i} />)}
        {Array.from({ length: n }, (_, i) => { const d = fmtYMD(year, mi + 1, i + 1); const c = count[d] ?? 0
          return <button key={d} onClick={() => onDay(d)} className={cx('text-[11px] h-6 rounded', d === today ? 'bg-ink-50 text-ink-950 font-semibold' : c ? 'text-ink-50' : 'text-ink-500 hover:bg-ink-800')} style={d !== today && c ? { background: `rgb(var(--accent) / ${Math.min(0.5, 0.12 + c * 0.08)})` } : undefined} aria-label={`${d}: ${c} items`}>{i + 1}</button> })}
      </div></div> })}</div>
}

function Agenda({ items, today, onOpen, q }: { items: CalItem[]; today: string; onOpen: (i: CalItem) => void; q: string }) {
  const prefs = usePrefs()
  const byDay: Record<string, CalItem[]> = {}; for (const i of items) if (!i.done) (byDay[i.date] ??= []).push(i)
  const days = Object.keys(byDay).sort()
  if (!days.length) return <Empty icon={<CalendarDays size={20} />} title={q ? 'Nothing matches your search' : 'Nothing scheduled in the next 60 days'} action={<button className="btn-outline" onClick={() => openQuickAdd({ dueDate: today })}>Add a task for today</button>} />
  return <div className="space-y-5">{days.map(d => <section key={d}>
    <h2 className="text-sm font-semibold text-ink-100 pb-1.5 border-b border-ink-800 mb-1">{relativeDay(d, today, prefs.dateFormat)} <span className="text-ink-500 font-normal">· {formatDate(d, prefs.dateFormat)}</span></h2>
    {byDay[d].map(i => <button key={i.key} onClick={() => onOpen(i)} className="w-full flex items-center gap-3 py-2 px-1 text-left hover:bg-ink-900 rounded-lg">
      <span className="w-20 text-xs text-ink-500 tabular-nums shrink-0">{i.allDay ? 'All day' : formatTime(i.start!)}</span>
      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: i.kind === 'event' ? i.color : PRIORITY_COLOR[(i.priority ?? 4) as 1] }} />
      <span className="flex-1 text-sm text-ink-100 truncate">{i.title}</span>
      {i.location && <span className="text-xs text-ink-500 hidden sm:flex items-center gap-1"><MapPin size={11} />{i.location}</span>}
      <span className="text-[10px] uppercase tracking-wider text-ink-500">{i.kind}</span>
    </button>)}
  </section>)}</div>
}
