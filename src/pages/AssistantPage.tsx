import { ReactNode, useRef, useState, useEffect } from 'react'
import { Sparkles, Send, Info, Check, CalendarClock, Flag, ListTree, AlertTriangle, Plus, FileUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getState, useData, usePrefs, tx } from '../lib/store'
import { useToday } from '../lib/selectors'
import { workloadSummary, suggestPriorities, approachingDeadlines, findConflicts, planDay, suggestSchedule, breakDown, parseMany, detectIntent } from '../lib/assistant'
import { commitQuickAdd, createTask, createProject } from '../lib/actions'
import { relativeDay, formatTime, nowTimeIn, addDays } from '../lib/dates'
import { describeRecurrence } from '../lib/recur'
import { ParseResult } from '../lib/nlp'
import { openTask } from '../lib/ui'
import { cx } from '../lib/util'
import { PageHeader, toast, PRIORITY_COLOR } from '../components/ui'

type Msg = { id: number; role: 'user' | 'bot'; body: ReactNode }
const CHIPS = ['Summarize my workload', 'Plan my day', 'What should I focus on?', 'Approaching deadlines', 'Any scheduling conflicts?', 'Suggest dates for undated tasks', 'Break down: launch my website', 'Add: Call the bank tomorrow 10am p2; Buy groceries']

export function AssistantPage() {
  const [msgs, setMsgs] = useState<Msg[]>([{ id: 0, role: 'bot', body: <Intro /> }])
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])
  const send = (t: string) => {
    const q = t.trim(); if (!q) return
    setMsgs(m => [...m, { id: Date.now(), role: 'user', body: q }, { id: Date.now() + 1, role: 'bot', body: <Reply q={q} /> }]); setText('')
  }
  return <><PageHeader icon={<Sparkles size={24} className="text-ink-400" />} title="Assistant" subtitle="Plans, priorities and summaries computed on your device." />
    <div className="flex items-start gap-2 rounded-xl border border-ink-800 bg-ink-900/50 px-4 py-3 mb-5 text-xs text-ink-400"><Info size={14} className="shrink-0 mt-0.5" /><span>This assistant is <b className="text-ink-200">rule-based</b> and runs entirely in your browser. It does not use an AI model or any paid service, and it never changes anything until you press <b className="text-ink-200">Apply</b>.</span></div>
    <Link to="/import" className="flex items-center gap-2 rounded-xl border border-ink-800 px-4 py-3 mb-5 text-sm text-ink-200 hover:border-ink-600" data-testid="assistant-import"><FileUp size={15} className="text-ink-400" />Have a PDF or Excel file? <span className="text-ink-400">Import it and DAYFLOW organizes it into tasks.</span></Link>
    <div className="space-y-4 mb-40 md:mb-28">{msgs.map(m => <div key={m.id} className={cx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
      <div className={cx('max-w-[95%] md:max-w-[85%] rounded-2xl px-4 py-3 text-sm', m.role === 'user' ? 'bg-ink-50 text-ink-950' : 'card !rounded-2xl text-ink-200 w-full')}>{m.body}</div></div>)}<div ref={end} /></div>
    <div className="fixed bottom-16 md:bottom-0 left-0 md:left-[268px] right-0 bg-ink-950/95 backdrop-blur border-t border-ink-800 px-4 md:px-8 py-3 z-20">
      <div className="max-w-[1036px] mx-auto">
        <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">{CHIPS.map(c => <button key={c} className="chip !h-7 !px-2.5 shrink-0 hover:border-ink-500" onClick={() => send(c)}>{c}</button>)}</div>
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); send(text) }}><input className="input !h-10" placeholder="Ask, or type tasks to add (one per line or separated by ;)" value={text} onChange={e => setText(e.target.value)} aria-label="Message the assistant" data-testid="assistant-input" /><button className="btn-primary !h-10" disabled={!text.trim()} aria-label="Send"><Send size={15} /></button></form>
      </div>
    </div>
  </>
}
function Intro() {
  return <div className="space-y-2"><div className="font-medium text-ink-50 flex items-center gap-2"><Sparkles size={15} />How I can help</div>
    <ul className="text-ink-400 space-y-1 list-disc pl-5"><li>Summarize your workload and approaching deadlines</li><li>Suggest priorities, with the reasons behind each one</li><li>Plan your day into time blocks around your events</li><li>Find overlapping events and timed tasks</li><li>Spread undated tasks over realistic days</li><li>Break a big goal into steps (from templates)</li><li>Create tasks from natural language — several at once</li></ul></div>
}

function Reply({ q }: { q: string }) {
  const intent = detectIntent(q)
  switch (intent) {
    case 'summary': return <Summary />
    case 'priorities': return <Priorities />
    case 'deadlines': return <Deadlines />
    case 'conflicts': return <Conflicts />
    case 'plan': return <Plan q={q} />
    case 'schedule': return <Schedule />
    case 'breakdown': return <Breakdown goal={q.replace(/^.*?(break( it)? ?down|split|steps for|smaller steps for)[:\s]*/i, '').trim() || q} />
    case 'create': return <Create text={q.replace(/^(add|create|new task|remind me to)[:\s]*/i, '')} />
    default: return <div>I didn’t match that to something I can do. Try one of the suggestions below — for example “plan my day” or “add: dentist friday 3pm”.</div>
  }
}
function Summary() {
  const d = getState().data; const today = useToday(); const prefs = usePrefs()
  const s = workloadSummary(d, today)
  const h = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + 'm' : ''}` : `${m}m`
  return <div className="space-y-3"><div className="font-medium text-ink-50">Workload summary</div>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{[['Overdue', s.overdue.length], ['Due today', s.dueToday.length], ['Next 7 days', s.week.length], ['No date', s.noDate.length]].map(([l, v]) => <div key={l as string} className="rounded-lg bg-ink-800/60 px-3 py-2"><div className="text-lg font-semibold text-ink-50">{v}</div><div className="text-[11px] text-ink-500">{l}</div></div>)}</div>
    <p className="text-ink-400">Today’s list (overdue + due) is about <b className="text-ink-100">{h(s.todayMinutes)}</b> of work, using each task’s duration or 30 minutes when none is set. {s.busiest.minutes > 0 && <>Your heaviest day this week is <b className="text-ink-100">{relativeDay(s.busiest.day, today, prefs.dateFormat)}</b> ({s.busiest.count} tasks, ~{h(s.busiest.minutes)}).</>} {s.p1.length > 0 && <>{s.p1.length} open task{s.p1.length > 1 ? 's are' : ' is'} marked P1.</>}</p>
  </div>
}
function Priorities() {
  const today = useToday(); const [applied, setApplied] = useState(false)
  const list = suggestPriorities(getState().data, today).slice(0, 8)
  const changes = list.filter(x => x.suggested < x.task.priority)
  if (!list.length) return <div>You have no open tasks — nothing to prioritize.</div>
  return <div className="space-y-3"><div className="font-medium text-ink-50">Suggested focus order</div>
    <ol className="space-y-1.5">{list.map((x, i) => <li key={x.task.id} className="flex items-start gap-2"><span className="text-ink-500 w-4 tabular-nums">{i + 1}.</span><button className="flex-1 text-left" onClick={() => openTask(x.task.id)}><span className="text-ink-100">{x.task.title}</span><span className="block text-[11px] text-ink-500">{x.reasons.join(' · ') || 'no deadline or priority'}</span></button>{x.suggested < x.task.priority && <span className="chip" style={{ color: PRIORITY_COLOR[x.suggested] }}>P{x.task.priority} → P{x.suggested}</span>}</li>)}</ol>
    {changes.length > 0 && <button className="btn-primary !h-8" disabled={applied} onClick={() => { tx('Applied suggested priorities', t => changes.forEach(c => t.update('tasks', c.task.id, { priority: c.suggested }))); setApplied(true); toast(`Raised priority on ${changes.length} task${changes.length > 1 ? 's' : ''}`, { undo: true }) }}>{applied ? <><Check size={14} />Applied</> : <><Flag size={14} />Apply {changes.length} priority change{changes.length > 1 ? 's' : ''}</>}</button>}
    <p className="text-[11px] text-ink-500">Scoring: overdue days, closeness of deadline, current priority and age. Priorities are only ever raised, never lowered.</p>
  </div>
}
function Deadlines() {
  const today = useToday(); const prefs = usePrefs(); const r = approachingDeadlines(getState().data, today)
  if (!r.tasks.length && !r.projects.length && !r.goals.length) return <div>No deadlines in the next 7 days (projects and goals: 14 days).</div>
  return <div className="space-y-2"><div className="font-medium text-ink-50">Approaching deadlines</div>
    {r.tasks.map(t => <button key={t.id} onClick={() => openTask(t.id)} className="w-full flex justify-between text-left"><span className="text-ink-200">{t.title}</span><span className="text-xs text-ink-500">{relativeDay(t.dueDate!, today, prefs.dateFormat)}{t.dueTime && ' ' + formatTime(t.dueTime)}</span></button>)}
    {r.projects.map(p => <div key={p.id} className="flex justify-between"><span className="text-ink-200">Project: {p.name}</span><span className="text-xs text-ink-500">{relativeDay(p.targetDate!, today, prefs.dateFormat)}</span></div>)}
    {r.goals.map(g => <div key={g.id} className="flex justify-between"><span className="text-ink-200">Goal: {g.title}</span><span className="text-xs text-ink-500">{relativeDay(g.targetDate!, today, prefs.dateFormat)}</span></div>)}
  </div>
}
function Conflicts() {
  const today = useToday(); const prefs = usePrefs(); const c = findConflicts(getState().data, today, 14)
  if (!c.length) return <div className="flex items-center gap-2"><Check size={15} className="text-accent" />No overlapping events or timed tasks in the next 14 days.</div>
  return <div className="space-y-2"><div className="font-medium text-ink-50 flex items-center gap-2"><AlertTriangle size={15} className="text-amber-400" />{c.length} conflict{c.length > 1 ? 's' : ''} found</div>
    {c.map((x, i) => <div key={i} className="text-ink-300">{relativeDay(x.date, today, prefs.dateFormat)} at {formatTime(x.time)}: <b className="text-ink-100">{x.a}</b> overlaps <b className="text-ink-100">{x.b}</b></div>)}</div>
}
function Plan({ q }: { q: string }) {
  const today = useToday(); const prefs = usePrefs(); const [applied, setApplied] = useState(false)
  const date = /tomorrow/i.test(q) ? addDays(today, 1) : today
  const p = planDay(getState().data, prefs, date, today, nowTimeIn(prefs.timezone))
  return <div className="space-y-3"><div className="font-medium text-ink-50">Proposed plan for {relativeDay(date, today, prefs.dateFormat).toLowerCase()} · {prefs.workStart}–{prefs.workEnd}</div>
    {!p.workday && <p className="text-amber-300/80 text-xs">This isn’t one of your working days (Settings → Working hours). The plan still uses your working hours.</p>}
    {!p.blocks.length ? <p className="text-ink-400">Nothing to schedule — no dated tasks without a time, and no urgent undated tasks.</p> :
      <div className="space-y-1">{p.blocks.map((b, i) => <div key={i} className={cx('flex items-center gap-3 rounded-lg px-3 py-1.5', b.kind === 'proposed' ? 'bg-accent/10 border border-accent/30' : 'bg-ink-800/50')}><span className="text-xs text-ink-500 w-24 tabular-nums">{formatTime(b.start)}–{formatTime(b.end)}</span><span className="flex-1 truncate text-ink-100">{b.title}</span><span className="text-[10px] uppercase tracking-wider text-ink-500">{b.kind === 'proposed' ? 'new' : b.kind}</span></div>)}</div>}
    {p.unscheduled.length > 0 && <p className="text-xs text-ink-500">Didn’t fit: {p.unscheduled.map(t => t.title).join(', ')}. Consider moving them to another day.</p>}
    {p.proposed.length > 0 && <button className="btn-primary !h-8" disabled={applied} onClick={() => { tx('Applied day plan', t => p.proposed.forEach(b => t.update('tasks', b.taskId!, { dueDate: date, dueTime: b.start }))); setApplied(true); toast(`Scheduled ${p.proposed.length} task${p.proposed.length > 1 ? 's' : ''}`, { undo: true }) }}>{applied ? <><Check size={14} />Applied</> : <><CalendarClock size={14} />Apply {p.proposed.length} time block{p.proposed.length > 1 ? 's' : ''}</>}</button>}
  </div>
}
function Schedule() {
  const today = useToday(); const prefs = usePrefs(); const [applied, setApplied] = useState(false)
  const s = suggestSchedule(getState().data, prefs, today)
  if (!s.length) return <div>No undated tasks to schedule.</div>
  return <div className="space-y-3"><div className="font-medium text-ink-50">Suggested dates (≤3h of tasks per working day)</div>
    {s.map(x => <div key={x.task.id} className="flex justify-between gap-3"><span className="text-ink-200 truncate">{x.task.title}</span><span className="text-xs text-ink-500 shrink-0">{relativeDay(x.date, today, prefs.dateFormat)}</span></div>)}
    <button className="btn-primary !h-8" disabled={applied} onClick={() => { tx('Applied suggested dates', t => s.forEach(x => t.update('tasks', x.task.id, { dueDate: x.date }))); setApplied(true); toast(`Dated ${s.length} tasks`, { undo: true }) }}>{applied ? <><Check size={14} />Applied</> : <><CalendarClock size={14} />Apply {s.length} dates</>}</button></div>
}
function Breakdown({ goal }: { goal: string }) {
  const r = breakDown(goal); const [steps, setSteps] = useState(r.steps); const [done, setDone] = useState(false)
  const projects = useData('projects'); const [target, setTarget] = useState('__new')
  return <div className="space-y-3"><div className="font-medium text-ink-50 flex items-center gap-2"><ListTree size={15} />Steps for “{goal}”</div>
    <p className="text-[11px] text-ink-500">From the “{r.template}” template — edit, remove or reorder before applying.</p>
    <div className="space-y-1">{steps.map((s, i) => <div key={i} className="flex items-center gap-2"><span className="text-ink-500 text-xs w-4">{i + 1}.</span><input className="flex-1 bg-transparent outline-none border-b border-transparent focus:border-ink-700 text-ink-200" value={s} onChange={e => setSteps(steps.map((x, j) => j === i ? e.target.value : x))} /><button className="text-ink-500 hover:text-red-400 text-xs" onClick={() => setSteps(steps.filter((_, j) => j !== i))} aria-label="Remove step">✕</button></div>)}</div>
    <div className="flex flex-wrap gap-2 items-center"><select className="input !h-8 !w-auto text-xs" value={target} onChange={e => setTarget(e.target.value)}><option value="__new">New project “{goal.slice(0, 40)}”</option><option value="">Inbox (as subtasks of one task)</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <button className="btn-primary !h-8" disabled={done || !steps.filter(Boolean).length} onClick={() => {
        tx('Created steps', t => {
          if (target === '') { const parent = createTask({ title: goal }, t); steps.filter(Boolean).forEach((s, i) => createTask({ title: s, parentId: parent.id, order: i + 1 }, t)) }
          else { const pid = target === '__new' ? t.insert('projects', { ...createProjectDefaults(goal) }).id : target; steps.filter(Boolean).forEach((s, i) => createTask({ title: s, projectId: pid, order: Date.now() + i }, t)) }
        }); setDone(true); toast(`${steps.filter(Boolean).length} steps created`, { undo: true }) }}>{done ? <><Check size={14} />Created</> : <><Plus size={14} />Create {steps.filter(Boolean).length} tasks</>}</button></div>
  </div>
}
import { newProjectDefaults } from '../lib/actions'
const createProjectDefaults = (name: string) => newProjectDefaults({ name: name.slice(0, 60) })
void createProject

function Create({ text }: { text: string }) {
  const projects = useData('projects'), labels = useData('labels'); const today = useToday(); const prefs = usePrefs()
  const [rows] = useState<ParseResult[]>(() => parseMany(text, { today, nowTime: nowTimeIn(prefs.timezone), projects, labels }))
  const [sel, setSel] = useState(rows.map(() => true)); const [done, setDone] = useState(false)
  if (!rows.length) return <div>I couldn’t find any tasks in that.</div>
  return <div className="space-y-3"><div className="font-medium text-ink-50">I understood {rows.length} task{rows.length > 1 ? 's' : ''} — review before adding:</div>
    {rows.map((r, i) => <label key={i} className="flex items-start gap-2.5"><input type="checkbox" className="mt-1" checked={sel[i]} onChange={() => setSel(s => s.map((x, j) => j === i ? !x : x))} />
      <div><div className="text-ink-100">{r.title}</div><div className="text-[11px] text-ink-500 flex flex-wrap gap-x-2">{r.dueDate && <span>{relativeDay(r.dueDate, today, prefs.dateFormat)}</span>}{r.dueTime && <span>{formatTime(r.dueTime)}</span>}{r.recurrence && <span>{describeRecurrence(r.recurrence)}</span>}{r.priority && <span>P{r.priority}</span>}{r.projectName && <span>#{r.projectName}{!r.projectId && ' (new)'}</span>}{r.labelNames.map(l => <span key={l}>@{l}</span>)}</div>
        {r.uncertain.map((u, k) => <div key={k} className="text-[11px] text-amber-400/90">⚠ {u}</div>)}</div></label>)}
    <button className="btn-primary !h-8" disabled={done || !sel.some(Boolean)} onClick={() => { let n = 0; rows.forEach((r, i) => { if (sel[i] && commitQuickAdd(r)) n++ }); setDone(true); toast(`Added ${n} task${n === 1 ? '' : 's'}`, { undo: n === 1 }) }}>{done ? <><Check size={14} />Added</> : <><Plus size={14} />Add {sel.filter(Boolean).length} task{sel.filter(Boolean).length === 1 ? '' : 's'}</>}</button>
  </div>
}
