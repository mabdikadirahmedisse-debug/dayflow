import { ReactNode, Suspense, lazy, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, CalendarCheck2, CalendarRange, CalendarDays, Hash, Repeat2, Wallet, Target, Sparkles, Settings2, ArrowRight, Check, ChevronUp, ChevronDown, Eye, EyeOff } from 'lucide-react'
import { useData, usePrefs, useStore, setPrefs } from '../lib/store'
import { useToday, activeTasks, projectProgress, habitStats, isScheduled, goalProgress, sortTasks } from '../lib/selectors'
import { toggleHabit } from '../lib/actions'
import { calendarItems } from '../lib/calendar'
import { addDays, relativeDay, formatTime, WD_LONG, weekday, formatDate, monthKey, nowTimeIn } from '../lib/dates'
import { fmtMoney, sum, cx } from '../lib/util'
import { openEvent, openTask } from '../lib/ui'
import { WidgetId } from '../lib/types'
import { TaskItem } from '../components/TaskItem'
import { QuickAddForm } from '../components/QuickAdd'
import { Progress, Modal } from '../components/ui'
import { ProjectIcon } from '../components/icons'
// Preview builds only; the public build leaves this out entirely.
const PreviewCard = import.meta.env.VITE_PREVIEW === 'true' ? lazy(() => import('../preview/PreviewCard')) : null

const NAMES: Record<WidgetId, string> = { quickadd: 'Quick add', today: 'Today’s tasks', overdue: 'Overdue', upcoming: 'Upcoming deadlines', calendar: 'Calendar preview', projects: 'Project progress', habits: 'Habits today', goals: 'Active goals', finance: 'Finance overview', summary: 'Productivity summary' }
function W({ title, icon, to, children, span }: { title: string; icon: ReactNode; to?: string; children: ReactNode; span?: boolean }) {
  return <section className={cx('card p-5 flex flex-col min-h-[180px]', span && 'lg:col-span-2')}>
    <div className="flex items-center justify-between mb-3"><h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink-100 tracking-wide">{icon}{title}</h2>{to && <Link to={to} className="text-xs text-ink-500 hover:text-ink-100 flex items-center gap-1">Open<ArrowRight size={12} /></Link>}</div>
    <div className="flex-1">{children}</div>
  </section>
}
const Muted = ({ children }: { children: ReactNode }) => <div className="text-sm text-ink-500 py-6 text-center">{children}</div>

export function Dashboard() {
  const prefs = usePrefs(); const profile = useStore(s => s.profile); const today = useToday()
  const tasks = useData('tasks'), projects = useData('projects'), habits = useData('habits'), logs = useData('habitLogs'), goals = useData('goals'), txs = useData('transactions'), events = useData('events'), completions = useData('completions')
  const [customize, setCustomize] = useState(false)
  const hour = Number(nowTimeIn(prefs.timezone).slice(0, 2))
  const greet = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const act = activeTasks(tasks)
  const todayT = act.filter(t => t.dueDate === today && !t.parentId), overdue = act.filter(t => t.dueDate && t.dueDate < today && !t.parentId)
  const upcoming = sortTasks(act.filter(t => t.dueDate && t.dueDate > today && t.dueDate <= addDays(today, 7) && !t.parentId), 'date')
  const cal = calendarItems(events, tasks.filter(t => !t.completed), today, addDays(today, 2), prefs.timezone).filter(i => i.kind === 'event' || i.start)
  const doneToday = completions.filter(c => c.date === today).length
  const week = completions.filter(c => c.date > addDays(today, -7)).length, prevWeek = completions.filter(c => c.date > addDays(today, -14) && c.date <= addDays(today, -7)).length
  const hToday = habits.filter(h => !h.archived && !h.paused && isScheduled(h, today))
  const mtx = txs.filter(t => t.currency === prefs.baseCurrency && t.date.startsWith(monthKey(today)))
  const fm = (n: number) => fmtMoney(n, prefs.baseCurrency, prefs.privacy.hideAmounts)
  const widgets: Record<WidgetId, ReactNode> = {
    quickadd: <W key="qa" title="Quick add" icon={<Sparkles size={14} className="text-ink-500" />} span><QuickAddForm compact autoFocus={false} /></W>,
    today: <W key="today" title={`Today · ${todayT.length}`} icon={<CalendarCheck2 size={14} className="text-ink-500" />} to="/today">{todayT.length ? <div className="-mx-2">{sortTasks(todayT, 'date').slice(0, 7).map(t => <TaskItem key={t.id} task={t} draggable={false} showProject compact />)}{todayT.length > 7 && <Link to="/today" className="block text-xs text-ink-500 px-2 pt-2">+{todayT.length - 7} more</Link>}</div> : <Muted>Nothing due today.</Muted>}</W>,
    overdue: <W key="overdue" title={`Overdue · ${overdue.length}`} icon={<AlertCircle size={14} className={overdue.length ? 'text-red-400' : 'text-ink-500'} />} to="/overdue">{overdue.length ? <div className="-mx-2">{sortTasks(overdue, 'date').slice(0, 5).map(t => <TaskItem key={t.id} task={t} draggable={false} showProject compact />)}</div> : <Muted>Nothing overdue. Nicely done.</Muted>}</W>,
    upcoming: <W key="up" title="Upcoming deadlines" icon={<CalendarRange size={14} className="text-ink-500" />} to="/upcoming">{upcoming.length ? <div className="space-y-1.5">{upcoming.slice(0, 6).map(t => <button key={t.id} onClick={() => openTask(t.id)} className="w-full flex justify-between gap-3 text-sm text-left hover:text-ink-50"><span className="truncate text-ink-200">{t.title}</span><span className="text-xs text-ink-500 shrink-0">{relativeDay(t.dueDate!, today, prefs.dateFormat)}</span></button>)}</div> : <Muted>No deadlines in the next 7 days.</Muted>}</W>,
    calendar: <W key="cal" title="Next 3 days" icon={<CalendarDays size={14} className="text-ink-500" />} to="/calendar">{cal.length ? <div className="space-y-1.5">{cal.slice(0, 6).map(i => <button key={i.key} onClick={() => i.kind === 'event' ? openEvent({ id: i.id, date: i.occurrence }) : openTask(i.id)} className="w-full flex items-center gap-3 text-sm text-left"><span className="w-16 text-xs text-ink-500 shrink-0">{i.date === today ? '' : relativeDay(i.date, today).slice(0, 3) + ' '}{i.allDay ? 'All day' : formatTime(i.start!)}</span><span className="h-2 w-2 rounded-full shrink-0" style={{ background: i.kind === 'event' ? i.color : 'rgb(var(--c-400))' }} /><span className="truncate text-ink-200">{i.title}</span></button>)}</div> : <Muted>No events or timed tasks. <button className="underline" onClick={() => openEvent({ date: today })}>Add an event</button></Muted>}</W>,
    projects: <W key="pr" title="Project progress" icon={<Hash size={14} className="text-ink-500" />} to="/projects">{projects.filter(p => p.status === 'active').length ? <div className="space-y-3">{projects.filter(p => p.status === 'active').slice(0, 5).map(p => { const pr = projectProgress(p, tasks); return <Link key={p.id} to={'/project/' + p.id} className="block"><div className="flex justify-between text-sm mb-1"><span className="flex items-center gap-2 text-ink-200 truncate"><ProjectIcon name={p.icon} size={p.icon === 'circle' ? 7 : 12} color={p.color} />{p.name}</span><span className="text-xs text-ink-500 tabular-nums">{pr.done}/{pr.total}</span></div><Progress pct={pr.pct} /></Link> })}</div> : <Muted>No active projects yet.</Muted>}</W>,
    habits: <W key="hb" title={`Habits · ${hToday.filter(h => logs.some(l => l.habitId === h.id && l.date === today)).length}/${hToday.length}`} icon={<Repeat2 size={14} className="text-ink-500" />} to="/habits">{hToday.length ? <div className="space-y-1">{hToday.slice(0, 6).map(h => { const st = habitStats(h, logs, today, prefs.weekStart); return <button key={h.id} onClick={() => toggleHabit(h.id, today)} aria-pressed={st.doneToday} className="w-full flex items-center gap-3 py-1 text-sm text-left"><span className={cx('h-5 w-5 rounded-full border flex items-center justify-center shrink-0', st.doneToday ? 'border-transparent text-ink-950' : 'border-ink-600')} style={st.doneToday ? { background: h.color } : undefined}>{st.doneToday && <Check size={12} strokeWidth={3} />}</span><span className={cx('flex-1 truncate', st.doneToday ? 'text-ink-500' : 'text-ink-200')}>{h.name}</span><span className="text-xs text-ink-500">{st.streak}{st.unit === 'week' ? 'w' : 'd'}</span></button> })}</div> : <Muted>No habits scheduled today.</Muted>}</W>,
    goals: <W key="gl" title="Active goals" icon={<Target size={14} className="text-ink-500" />} to="/goals">{goals.filter(g => g.status === 'active').length ? <div className="space-y-3">{goals.filter(g => g.status === 'active').slice(0, 4).map(g => { const pr = goalProgress(g, projects, tasks); return <div key={g.id}><div className="flex justify-between text-sm mb-1"><span className="truncate text-ink-200">{g.title}</span><span className="text-xs text-ink-500">{pr.pct}%</span></div><Progress pct={pr.pct} /></div> })}</div> : <Muted>No active goals.</Muted>}</W>,
    finance: <W key="fn" title={`Finance · ${prefs.baseCurrency}`} icon={<Wallet size={14} className="text-ink-500" />} to="/finance">{txs.length ? <div className="grid grid-cols-2 gap-3 text-sm">
      <div><div className="label !mb-0.5">Income (month)</div><div className="text-lg text-ink-50 tabular-nums">{fm(sum(mtx.filter(t => t.type === 'income').map(t => t.amount)))}</div></div>
      <div><div className="label !mb-0.5">Expenses (month)</div><div className="text-lg text-ink-50 tabular-nums">{fm(sum(mtx.filter(t => t.type === 'expense').map(t => t.amount)))}</div></div>
      <div className="col-span-2"><div className="label !mb-0.5">Recorded balance</div><div className="text-lg text-ink-50 tabular-nums">{fm(sum(txs.filter(t => t.currency === prefs.baseCurrency).map(t => t.type === 'income' ? t.amount : -t.amount)))}</div><div className="text-[10px] text-ink-500">From your entries — not a bank balance</div></div>
    </div> : <Muted>No transactions recorded.</Muted>}</W>,
    summary: <W key="sm" title="Productivity summary" icon={<Sparkles size={14} className="text-ink-500" />} to="/analytics"><div className="grid grid-cols-3 gap-3 text-center">
      <div><div className="text-2xl font-semibold text-ink-50 tabular-nums">{doneToday}</div><div className="text-[11px] text-ink-500">done today</div></div>
      <div><div className="text-2xl font-semibold text-ink-50 tabular-nums">{week}</div><div className="text-[11px] text-ink-500">last 7 days</div></div>
      <div><div className="text-2xl font-semibold text-ink-50 tabular-nums">{act.length}</div><div className="text-[11px] text-ink-500">open tasks</div></div>
    </div>{(week || prevWeek) ? <div className="text-xs text-ink-500 text-center mt-4">{week >= prevWeek ? `${week - prevWeek} more` : `${prevWeek - week} fewer`} completions than the previous 7 days ({prevWeek}).</div> : null}</W>,
  }
  return <>
    {PreviewCard && <Suspense fallback={null}><PreviewCard /></Suspense>}
    <div className="flex flex-wrap items-end justify-between gap-3 mb-8">
      <div><div className="text-xs uppercase tracking-[0.2em] text-ink-500">{WD_LONG[weekday(today)]} · {formatDate(today, prefs.dateFormat)}</div><h1 className="h-display text-3xl md:text-4xl mt-2">{greet}{profile?.name ? `, ${profile.name.split(' ')[0]}` : ''}.</h1>
        <p className="text-sm text-ink-400 mt-2">{todayT.length + overdue.length === 0 ? 'Your day is clear.' : `${todayT.length} task${todayT.length === 1 ? '' : 's'} today${overdue.length ? ` · ${overdue.length} overdue` : ''}.`}</p></div>
      <button className="btn-ghost" onClick={() => setCustomize(true)}><Settings2 size={15} />Customize</button>
    </div>
    <div className="grid lg:grid-cols-2 gap-4">{prefs.widgets.filter(w => w.visible).map(w => widgets[w.id])}</div>
    <Modal open={customize} onClose={() => setCustomize(false)} title="Customize dashboard">
      <div className="space-y-1">{prefs.widgets.map((w, i) => <div key={w.id} className="flex items-center gap-2 py-1.5">
        <button className="btn-icon" onClick={() => setPrefs({ widgets: prefs.widgets.map(x => x.id === w.id ? { ...x, visible: !x.visible } : x) })} aria-label={w.visible ? `Hide ${NAMES[w.id]}` : `Show ${NAMES[w.id]}`}>{w.visible ? <Eye size={15} /> : <EyeOff size={15} className="text-ink-500" />}</button>
        <span className={cx('flex-1 text-sm', w.visible ? 'text-ink-100' : 'text-ink-500')}>{NAMES[w.id]}</span>
        <button className="btn-icon" disabled={i === 0} onClick={() => { const a = [...prefs.widgets]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setPrefs({ widgets: a }) }} aria-label="Move up"><ChevronUp size={15} /></button>
        <button className="btn-icon" disabled={i === prefs.widgets.length - 1} onClick={() => { const a = [...prefs.widgets]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; setPrefs({ widgets: a }) }} aria-label="Move down"><ChevronDown size={15} /></button>
      </div>)}</div>
    </Modal>
  </>
}
