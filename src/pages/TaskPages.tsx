import { useMemo, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { Inbox, CalendarCheck2, CalendarRange, AlertCircle, ListTodo, CheckCircle2, Flag, Hash, MoreHorizontal, Pencil, Archive, Trash2, Star, Plus, Tag, SlidersHorizontal, ChevronLeft, ChevronRight, RotateCcw, CalendarClock, ArchiveRestore, Copy, History } from 'lucide-react'
import { useData, usePrefs } from '../lib/store'
import { activeTasks, useToday, projectProgress, useLookups } from '../lib/selectors'
import { updateTask, updateProject, deleteProject, deleteLabel, updateLabel, createLabel, saveFilter, deleteFilter, toggleComplete, LABEL_COLORS } from '../lib/actions'
import { runFilter } from '../lib/filter'
import { addDays, relativeDay, formatDate, WD_SHORT, weekday, diffDays } from '../lib/dates'
import { tx } from '../lib/store'
import { cx } from '../lib/util'
import { TaskViews, TaskTree, MonthTasks } from '../components/TaskViews'
import { QuickAddForm } from '../components/QuickAdd'
import { ProjectEditor } from '../components/ProjectEditor'
import { DuplicateProjectDialog } from '../components/DuplicateProjectDialog'
import { ProjectIcon } from '../components/icons'
import { PageHeader, Empty, Menu, MenuItem, MenuSep, confirmDialog, toast, Progress, Modal, Field, ColorDots, Segmented } from '../components/ui'

export function InboxPage() {
  const tasks = useData('tasks'), projects = useData('projects')
  // Tasks whose project was deleted on another device (while this one was offline) land here, not out of sight.
  const ids = useMemo(() => new Set(projects.map(p => p.id)), [projects])
  return <><PageHeader icon={<Inbox size={24} className="text-ink-400" />} title="Inbox" subtitle="Everything without a project. Capture now, organize later." />
    <TaskViews viewKey="inbox" tasks={tasks.filter(t => !t.projectId || !ids.has(t.projectId))} addDefaults={{ projectId: null }} showProject={false} emptyTitle="Inbox zero" emptyBody="Nothing waiting to be organized. Press Q anywhere to capture a task." /></>
}

export function TodayPage() {
  const tasks = useData('tasks'); const today = useToday(); const prefs = usePrefs()
  const list = tasks.filter(t => t.dueDate && (t.dueDate <= today) && (!t.completed || t.dueDate === today))
  const overdue = activeTasks(tasks).filter(t => t.dueDate && t.dueDate < today)
  return <><PageHeader icon={<CalendarCheck2 size={24} className="text-ink-400" />} title="Today" subtitle={`${WD_SHORT[weekday(today)]} · ${formatDate(today, prefs.dateFormat)} · ${activeTasks(list).length} task${activeTasks(list).length === 1 ? '' : 's'}`} />
    {overdue.length > 0 && <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/25 bg-red-500/5 px-4 py-3">
      <div className="text-sm text-red-300 flex items-center gap-2"><AlertCircle size={15} />{overdue.length} overdue task{overdue.length > 1 ? 's' : ''}</div>
      <button className="btn-outline !h-8 text-xs" onClick={() => { tx('Rescheduled overdue tasks', t => overdue.forEach(o => t.update('tasks', o.id, { dueDate: today }))); toast(`${overdue.length} task${overdue.length > 1 ? 's' : ''} moved to today`, { undo: true }) }}><CalendarClock size={13} />Reschedule all to today</button>
    </div>}
    <TaskViews viewKey="today" tasks={list} addDefaults={{ dueDate: today }} defaultSort="date" emptyTitle="You’re all clear for today" emptyBody="Enjoy the space — or plan ahead in Upcoming." /></>
}

export function UpcomingPage() {
  const tasks = useData('tasks'); const today = useToday(); const prefs = usePrefs()
  const [start, setStart] = useState(today)
  const [mode, setMode] = useState<'list' | 'calendar'>('list')
  const days = Array.from({ length: 14 }, (_, i) => addDays(start, i))
  const act = activeTasks(tasks)
  const overdue = act.filter(t => t.dueDate && t.dueDate < today)
  const [adding, setAdding] = useState<string | null>(null)
  return <><PageHeader icon={<CalendarRange size={24} className="text-ink-400" />} title="Upcoming" subtitle="Tasks organize themselves by date. Drag a task onto a day to reschedule."
    actions={<Segmented label="Mode" value={mode} onChange={setMode} options={[{ value: 'list', label: 'Days' }, { value: 'calendar', label: 'Month' }]} />} />
    {mode === 'calendar' ? <MonthTasks tasks={act} /> : <>
      <div className="flex items-center gap-2 mb-5 sticky top-0">
        <button className="btn-icon" onClick={() => setStart(s => s > today ? addDays(s, -7) < today ? today : addDays(s, -7) : s)} disabled={start <= today} aria-label="Previous week"><ChevronLeft size={16} /></button>
        <div className="grid grid-cols-7 gap-1 flex-1">{Array.from({ length: 7 }, (_, i) => addDays(start, i)).map(d => <a key={d} href={'#d-' + d} className={cx('rounded-lg py-1.5 text-center border', d === today ? 'border-ink-400' : 'border-ink-800')}><div className="text-[10px] uppercase text-ink-500">{WD_SHORT[weekday(d)]}</div><div className="text-sm text-ink-100 tabular-nums">{Number(d.slice(8))}</div><div className="text-[10px] text-ink-500 h-3">{act.filter(t => t.dueDate === d).length || ''}</div></a>)}</div>
        <button className="btn-icon" onClick={() => setStart(s => addDays(s, 7))} aria-label="Next week"><ChevronRight size={16} /></button>
      </div>
      {overdue.length > 0 && start === today && <DayBlock id="overdue" title="Overdue" tone="red" onDrop={null}><TaskTree roots={overdue.filter(t => !t.parentId || !overdue.some(o => o.id === t.parentId))} sort="date" showDone={false} showProject /></DayBlock>}
      {days.map(d => { const ts = act.filter(t => t.dueDate === d); const roots = ts.filter(t => !t.parentId || !ts.some(o => o.id === t.parentId))
        return <DayBlock key={d} id={'d-' + d} title={`${relativeDay(d, today, prefs.dateFormat)}${diffDays(d, today) > 1 && diffDays(d, today) < 7 ? '' : ''} · ${formatDate(d, prefs.dateFormat, false)}`} onDrop={id => { updateTask(id, { dueDate: d }, 'Task rescheduled'); toast(`Moved to ${relativeDay(d, today, prefs.dateFormat)}`, { undo: true }) }}>
          <TaskTree roots={roots} sort="date" showDone={false} showProject />
          {adding === d ? <div className="py-2"><QuickAddForm compact defaults={{ dueDate: d }} onDone={t => { if (!t) setAdding(null) }} /></div> : <button className="text-sm text-ink-500 hover:text-ink-100 py-2 pl-2 flex items-center gap-2" onClick={() => setAdding(d)}><Plus size={14} />Add task</button>}
        </DayBlock> })}
      <button className="btn-outline w-full" onClick={() => setStart(s => addDays(s, 14))}>Show the next two weeks</button>
    </>}
  </>
}
function DayBlock({ id, title, children, onDrop, tone }: { id: string; title: string; children: React.ReactNode; onDrop: ((id: string) => void) | null; tone?: 'red' }) {
  const [over, setOver] = useState(false)
  return <section id={id} className={cx('mb-6 scroll-mt-20 rounded-lg', over && 'drop-into')} onDragOver={e => { if (onDrop) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={e => { e.preventDefault(); setOver(false); const t = e.dataTransfer.getData('text/plain'); if (t && onDrop) onDrop(t) }}>
    <h2 className={cx('text-sm font-semibold pb-1.5 border-b border-ink-800 mb-1', tone === 'red' ? 'text-red-400' : 'text-ink-100')}>{title}</h2>{children}
  </section>
}

export function OverduePage() {
  const tasks = useData('tasks'); const today = useToday()
  const list = activeTasks(tasks).filter(t => t.dueDate && t.dueDate < today)
  return <><PageHeader icon={<AlertCircle size={24} className="text-red-400" />} title="Overdue" subtitle="Tasks whose date has passed."
    actions={list.length > 0 && <button className="btn-outline" onClick={() => { tx('Rescheduled overdue tasks', t => list.forEach(o => t.update('tasks', o.id, { dueDate: today }))); toast('Moved to today', { undo: true }) }}><CalendarClock size={14} />Move all to today</button>} />
    <TaskViews viewKey="overdue" tasks={list} defaultSort="date" emptyTitle="Nothing overdue" emptyBody="You’re on top of every deadline." /></>
}
export function AllTasksPage() {
  const tasks = useData('tasks')
  return <><PageHeader icon={<ListTodo size={24} className="text-ink-400" />} title="All tasks" subtitle="Every task across every project." />
    <TaskViews viewKey="all" tasks={tasks} defaultSort="date" emptyTitle="No tasks yet" emptyBody="Press Q or the + button to add your first task." addDefaults={{}} /></>
}
export function PrioritiesPage() {
  const tasks = useData('tasks')
  return <><PageHeader icon={<Flag size={24} className="text-ink-400" />} title="Priorities" subtitle="Drag cards between columns to change priority." />
    <TaskViews viewKey="priorities" tasks={tasks} defaultSort="date" defaultView="board" emptyTitle="No tasks" addDefaults={{}} /></>
}

export function CompletedPage() {
  const completions = useData('completions'), tasks = useData('tasks'); const lk = useLookups(); const prefs = usePrefs(); const today = useToday()
  const [limit, setLimit] = useState(100)
  const sorted = [...completions].sort((a, b) => b.at.localeCompare(a.at))
  const shown = sorted.slice(0, limit)
  const byDay: Record<string, typeof shown> = {}; for (const c of shown) (byDay[c.date] ??= []).push(c)
  return <><PageHeader icon={<CheckCircle2 size={24} className="text-ink-400" />} title="Completed" subtitle={`Full history · ${completions.length} completion${completions.length === 1 ? '' : 's'}`} />
    {!shown.length ? <Empty icon={<CheckCircle2 size={20} />} title="No completed tasks yet" body="Completed tasks — including every occurrence of recurring tasks — are kept here forever." /> :
      Object.entries(byDay).map(([d, cs]) => <section key={d} className="mb-6"><h2 className="text-sm font-semibold text-ink-100 pb-1.5 border-b border-ink-800 mb-1">{relativeDay(d, today, prefs.dateFormat)} <span className="text-ink-500 font-normal">· {cs.length}</span></h2>
        {cs.map(c => { const t = tasks.find(x => x.id === c.taskId); return <div key={c.id} className="flex items-center gap-3 py-2 border-b border-ink-800/60 text-sm">
          <CheckCircle2 size={16} className="text-ink-500 shrink-0" /><span className="flex-1 text-ink-300 line-through decoration-ink-600">{c.title}</span>
          <span className="text-xs text-ink-500 hidden sm:inline">{lk.projectName(c.projectId)}</span><span className="text-xs text-ink-500">{new Date(c.at).toLocaleTimeString([], { timeStyle: 'short' })}</span>
          {t?.completed ? <button className="btn-ghost !h-7 text-xs" onClick={() => { toggleComplete(t.id); toast('Task reopened', { undo: true }) }}><RotateCcw size={12} />Reopen</button> : t?.recurrence ? <span className="text-[11px] text-ink-500">recurring</span> : !t ? <span className="text-[11px] text-ink-500">deleted</span> : null}
        </div> })}
      </section>)}
    {sorted.length > limit && <button className="btn-outline w-full" onClick={() => setLimit(l => l + 200)}>Load more</button>}
  </>
}

export function ProjectPage() {
  const { id } = useParams(); const nav = useNavigate()
  const projects = useData('projects'), tasks = useData('tasks'), sections = useData('sections')
  const p = projects.find(x => x.id === id)
  const [edit, setEdit] = useState(false)
  const [dup, setDup] = useState(false)
  const prefs = usePrefs()
  if (!p) return <Empty title="Project not found" body="It may have been deleted." action={<Link to="/" className="btn-outline">Go to dashboard</Link>} />
  const prog = projectProgress(p, tasks)
  async function del() {
    const own = tasks.filter(t => t.projectId === p!.id), open = own.filter(t => !t.completed).length, secs = sections.filter(s => s.projectId === p!.id).length
    const v = await confirmDialog({ title: `Delete “${p!.name}”?`, body: <div className="space-y-2"><p>This project has <b className="text-ink-100">{own.length} task{own.length === 1 ? '' : 's'}</b> ({open} open) and {secs} section{secs === 1 ? '' : 's'}.</p><p><b className="text-ink-100">Move tasks to Inbox</b> keeps every task (sections are removed). <b className="text-red-300">Delete everything</b> permanently removes the tasks too. Completion history is kept either way.</p><p className="text-ink-500">Tip: archiving hides the project without deleting anything. You can also undo right after deleting.</p></div>,
      choices: own.length ? [{ label: 'Move tasks to Inbox', value: 'inbox' }, { label: 'Delete everything', value: 'delete', danger: true }] : [{ label: 'Delete project', value: 'delete', danger: true }] })
    if (!v) return
    deleteProject(p!.id, v as 'inbox' | 'delete'); toast(v === 'inbox' ? `Project deleted · ${own.length} tasks moved to Inbox` : 'Project and its tasks deleted', { undo: true }); nav('/inbox')
  }
  return <>
    <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
      <div className="min-w-0">
        <h1 className="h-display text-2xl md:text-[28px] flex items-center gap-3"><ProjectIcon name={p.icon} size={p.icon === 'circle' ? 12 : 22} color={p.color} />{p.name}{p.status !== 'active' && <span className="chip !h-6 text-xs capitalize">{p.status.replace('_', ' ')}</span>}</h1>
        {p.description && <p className="text-sm text-ink-400 mt-1.5 max-w-2xl">{p.description}</p>}
        <div className="flex flex-wrap items-center gap-4 mt-3 text-xs text-ink-500">
          <div className="flex items-center gap-2 w-48"><Progress pct={prog.pct} className="flex-1" /><span className="tabular-nums">{prog.pct}%</span></div>
          <span>{prog.done}/{prog.total} done</span>
          {p.startDate && <span>Start {formatDate(p.startDate, prefs.dateFormat)}</span>}{p.targetDate && <span>Target {formatDate(p.targetDate, prefs.dateFormat)}</span>}
        </div>
      </div>
      <div className="flex gap-1">
        <button className="btn-icon" onClick={() => updateProject(p.id, { favorite: !p.favorite })} aria-label={p.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={p.favorite}><Star size={16} fill={p.favorite ? 'currentColor' : 'none'} /></button>
        <Menu label="Project actions" trigger={o => <button className="btn-icon" onClick={o} aria-label="Project actions"><MoreHorizontal size={16} /></button>}>
          {c => <><MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setEdit(true) }}>Edit project</MenuItem>
            <MenuItem icon={<Copy size={14} />} onClick={() => { c(); setDup(true) }}>Duplicate…</MenuItem>
            <MenuItem icon={<History size={14} />} onClick={() => { c(); nav('/activity?project=' + p.id) }}>Activity</MenuItem>
            <MenuItem icon={p.status === 'archived' ? <ArchiveRestore size={14} /> : <Archive size={14} />} onClick={() => { c(); updateProject(p.id, { status: p.status === 'archived' ? 'active' : 'archived' }); toast(p.status === 'archived' ? 'Project restored' : 'Project archived', { undo: true }) }}>{p.status === 'archived' ? 'Unarchive' : 'Archive'}</MenuItem>
            <MenuSep /><MenuItem danger icon={<Trash2 size={14} />} onClick={() => { c(); del() }}>Delete project…</MenuItem></>}
        </Menu>
      </div>
    </div>
    <TaskViews viewKey={'project:' + p.id} tasks={tasks.filter(t => t.projectId === p.id)} project={p} addDefaults={{ projectId: p.id }} showProject={false} emptyTitle="No tasks in this project yet" emptyBody="Add a task below, or create sections to organize the work." />
    {edit && <ProjectEditor project={p} onClose={() => setEdit(false)} />}
    {dup && <DuplicateProjectDialog project={p} onClose={() => setDup(false)} />}
  </>
}

export function ProjectsManagePage() {
  const projects = useData('projects'), tasks = useData('tasks'), folders = useData('folders'); const prefs = usePrefs()
  const [editor, setEditor] = useState<string | 'new' | null>(null)
  const [dup, setDup] = useState<string | null>(null)
  const [show, setShow] = useState<'active' | 'archived' | 'all'>('active')
  const list = projects.filter(p => show === 'all' || (show === 'archived' ? p.status === 'archived' : p.status !== 'archived')).sort((a, b) => a.order - b.order)
  return <><PageHeader icon={<Hash size={24} className="text-ink-400" />} title="Projects" subtitle={`${projects.length} project${projects.length === 1 ? '' : 's'} · unlimited`} actions={<><Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }, { value: 'all', label: 'All' }]} /><button className="btn-primary" onClick={() => setEditor('new')}><Plus size={15} />New project</button></>} />
    {!list.length ? <Empty icon={<Hash size={20} />} title={show === 'archived' ? 'No archived projects' : 'No projects yet'} body="Projects group related tasks, with sections and four views." action={<button className="btn-primary" onClick={() => setEditor('new')}>Create a project</button>} /> :
      <div className="grid sm:grid-cols-2 gap-3">{list.map(p => { const pr = projectProgress(p, tasks); return <div key={p.id} className="card p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2"><Link to={'/project/' + p.id} className="flex items-center gap-2.5 font-medium text-ink-50 hover:underline min-w-0"><ProjectIcon name={p.icon} size={p.icon === 'circle' ? 9 : 16} color={p.color} /><span className="truncate">{p.name}</span></Link><span className="chip capitalize">{p.status.replace('_', ' ')}</span></div>
        <div className="flex items-center gap-2"><Progress pct={pr.pct} className="flex-1" /><span className="text-xs text-ink-500 tabular-nums">{pr.done}/{pr.total}</span></div>
        <div className="flex items-center justify-between text-xs text-ink-500"><span>{folders.find(f => f.id === p.folderId)?.name ?? 'No folder'}{p.targetDate && ` · due ${formatDate(p.targetDate, prefs.dateFormat)}`}</span>
          <div className="flex gap-1"><button className="btn-ghost !h-7 text-xs" onClick={() => setEditor(p.id)}>Edit</button><button className="btn-ghost !h-7 text-xs" onClick={() => setDup(p.id)}>Duplicate</button>{p.status === 'archived' && <button className="btn-ghost !h-7 text-xs" onClick={() => { updateProject(p.id, { status: 'active' }); toast('Project restored') }}>Unarchive</button>}</div></div>
      </div> })}</div>}
    {editor && <ProjectEditor project={editor === 'new' ? undefined : projects.find(p => p.id === editor)} onClose={() => setEditor(null)} />}
    {dup && projects.find(p => p.id === dup) && <DuplicateProjectDialog project={projects.find(p => p.id === dup)!} onClose={() => setDup(null)} />}
  </>
}

const FILTER_HELP = [['today', 'due today or overdue'], ['overdue', 'past due'], ['tomorrow', ''], ['7 days', 'next 7 days'], ['no date', ''], ['p1 … p4', 'priority'], ['@label', ''], ['#Project', ''], ['inbox', ''], ['search: word', 'text match'], ['recurring', ''], ['subtask', ''], ['before: 2027-01-31', 'also after:, on:'], ['&  |  !  ( )', 'and, or, not, grouping']]
export function FiltersPage() {
  const filters = useData('filters'), labels = useData('labels'), tasks = useData('tasks'); const lk = useLookups(); const today = useToday()
  const [editing, setEditing] = useState<{ id?: string; name: string; query: string; color: string } | null>(null)
  const [labelEdit, setLabelEdit] = useState<{ id?: string; name: string; color: string } | null>(null)
  const fc = { today, projectName: lk.projectName, labelName: lk.labelName }
  const preview = useMemo(() => editing?.query.trim() ? runFilter(editing.query, tasks, fc) : null, [editing?.query, tasks])
  return <><PageHeader icon={<SlidersHorizontal size={24} className="text-ink-400" />} title="Filters & Labels" subtitle="Save complex searches and organize tasks across projects." />
    <section className="mb-10">
      <div className="flex items-center justify-between mb-3"><h2 className="text-sm font-semibold text-ink-100">Saved filters</h2><button className="btn-outline !h-8" onClick={() => setEditing({ name: '', query: '', color: LABEL_COLORS[filters.length % LABEL_COLORS.length] })} data-testid="new-filter"><Plus size={14} />New filter</button></div>
      {!filters.length ? <div className="card p-5 text-sm text-ink-400">No saved filters yet. Try one like <code className="text-ink-200">(today | overdue) & p1</code> or <code className="text-ink-200">#Work & !@waiting</code>.</div> :
        <div className="grid sm:grid-cols-2 gap-2">{filters.sort((a, b) => a.order - b.order).map(f => { const r = runFilter(f.query, tasks, fc); return <div key={f.id} className="card !rounded-xl px-4 py-3 flex items-center gap-3">
          <SlidersHorizontal size={14} style={{ color: f.color }} /><Link to={'/filters/' + f.id} className="flex-1 min-w-0"><div className="text-sm text-ink-50 truncate">{f.name}</div><div className="text-xs text-ink-500 font-mono truncate">{f.query}</div></Link>
          <span className="text-xs text-ink-500">{r.error ? '!' : r.tasks.length}</span>
          <Menu label="Filter actions" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Actions for ${f.name}`}><MoreHorizontal size={15} /></button>}>{c => <><MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setEditing({ ...f }) }}>Edit</MenuItem><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); if (await confirmDialog({ title: `Delete filter “${f.name}”?`, body: 'Tasks are not affected.', confirm: 'Delete', danger: true })) { deleteFilter(f.id); toast('Filter deleted', { undo: true }) } }}>Delete</MenuItem></>}</Menu>
        </div> })}</div>}
    </section>
    <section>
      <div className="flex items-center justify-between mb-3"><h2 className="text-sm font-semibold text-ink-100">Labels</h2><button className="btn-outline !h-8" onClick={() => setLabelEdit({ name: '', color: LABEL_COLORS[labels.length % LABEL_COLORS.length] })} data-testid="new-label"><Plus size={14} />New label</button></div>
      {!labels.length ? <div className="card p-5 text-sm text-ink-400">No labels yet. Create one here or type <code className="text-ink-200">@name</code> when adding a task.</div> :
        <div className="grid sm:grid-cols-3 gap-2">{labels.map(l => <div key={l.id} className="card !rounded-xl px-4 py-2.5 flex items-center gap-3">
          <Tag size={14} style={{ color: l.color }} /><Link to={'/label/' + l.id} className="flex-1 text-sm text-ink-100 truncate">{l.name}</Link><span className="text-xs text-ink-500">{tasks.filter(t => t.labelIds.includes(l.id) && !t.completed).length}</span>
          <Menu label="Label actions" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Actions for ${l.name}`}><MoreHorizontal size={15} /></button>}>{c => <><MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setLabelEdit({ ...l }) }}>Edit</MenuItem><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); const n = tasks.filter(t => t.labelIds.includes(l.id)).length; if (await confirmDialog({ title: `Delete label “${l.name}”?`, body: n ? `It will be removed from ${n} task${n > 1 ? 's' : ''}. The tasks themselves are kept.` : 'No tasks use this label.', confirm: 'Delete label', danger: true })) { deleteLabel(l.id); toast('Label deleted', { undo: true }) } }}>Delete</MenuItem></>}</Menu>
        </div>)}</div>}
    </section>
    <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit filter' : 'New filter'} wide footer={<><button className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button><button className="btn-primary" disabled={!editing?.name.trim() || !editing?.query.trim() || !!preview?.error} onClick={() => { saveFilter({ ...editing!, name: editing!.name.trim() }); toast('Filter saved'); setEditing(null) }} data-testid="filter-save">Save filter</button></>}>
      {editing && <div className="space-y-4">
        <Field label="Name"><input className="input" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Urgent work" data-testid="filter-name" /></Field>
        <Field label="Query" error={preview?.error} hint={preview && !preview.error ? `${preview.tasks.length} matching task${preview.tasks.length === 1 ? '' : 's'}` : undefined}><input className="input font-mono" value={editing.query} onChange={e => setEditing({ ...editing, query: e.target.value })} placeholder="(today | overdue) & p1" data-testid="filter-query" /></Field>
        <Field label="Color"><ColorDots colors={LABEL_COLORS} value={editing.color} onChange={color => setEditing({ ...editing, color })} /></Field>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">{FILTER_HELP.map(([k, v]) => <button type="button" key={k} className="text-left hover:text-ink-100 text-ink-400" onClick={() => setEditing({ ...editing, query: (editing.query ? editing.query + ' & ' : '') + (k.includes('…') ? 'p1' : k.includes('|') ? '' : k) })}><code className="text-ink-200">{k}</code> {v && <span className="text-ink-500">— {v}</span>}</button>)}</div>
        {preview && !preview.error && preview.tasks.length > 0 && <div className="border-t border-ink-800 pt-3"><div className="label">Preview</div>{preview.tasks.slice(0, 6).map(t => <div key={t.id} className="text-sm text-ink-300 truncate py-0.5">• {t.title}</div>)}</div>}
      </div>}
    </Modal>
    <Modal open={!!labelEdit} onClose={() => setLabelEdit(null)} title={labelEdit?.id ? 'Edit label' : 'New label'} footer={<><button className="btn-ghost" onClick={() => setLabelEdit(null)}>Cancel</button><button className="btn-primary" disabled={!labelEdit?.name.trim()} onClick={() => { const n = labelEdit!.name.trim().replace(/^@/, '').replace(/\s+/g, '_'); if (labels.some(l => l.id !== labelEdit!.id && l.name.toLowerCase() === n.toLowerCase())) { toast('A label with that name exists', { kind: 'err' }); return } labelEdit!.id ? updateLabel(labelEdit!.id, { name: n, color: labelEdit!.color }) : createLabel(n, labelEdit!.color); toast('Label saved'); setLabelEdit(null) }} data-testid="label-save">Save</button></>}>
      {labelEdit && <div className="space-y-4"><Field label="Name" hint="Spaces become underscores so @labels work in quick add."><input className="input" value={labelEdit.name} onChange={e => setLabelEdit({ ...labelEdit, name: e.target.value })} data-testid="label-name" /></Field><Field label="Color"><ColorDots colors={LABEL_COLORS} value={labelEdit.color} onChange={color => setLabelEdit({ ...labelEdit, color })} /></Field></div>}
    </Modal>
  </>
}
export function FilterPage() {
  const { id } = useParams(); const filters = useData('filters'), tasks = useData('tasks'); const lk = useLookups(); const today = useToday()
  const f = filters.find(x => x.id === id)
  if (!f) return <Empty title="Filter not found" action={<Link className="btn-outline" to="/filters">All filters</Link>} />
  const r = runFilter(f.query, tasks, { today, projectName: lk.projectName, labelName: lk.labelName })
  const ids = new Set(r.tasks.map(t => t.id))
  const withDone = /completed/i.test(f.query) ? r.tasks : [...r.tasks, ...tasks.filter(t => t.completed && !ids.has(t.id) && runFilter(f.query + ' & completed', [t], { today, projectName: lk.projectName, labelName: lk.labelName }).tasks.length)]
  return <><PageHeader icon={<SlidersHorizontal size={24} style={{ color: f.color }} />} title={f.name} subtitle={<span className="font-mono">{f.query}</span>} />
    {r.error ? <div className="card p-4 text-sm text-red-400">{r.error}</div> : <TaskViews viewKey={'filter:' + f.id} tasks={withDone} defaultSort="date" emptyTitle="No tasks match this filter" />}</>
}
export function LabelPage() {
  const { id } = useParams(); const labels = useData('labels'), tasks = useData('tasks')
  const l = labels.find(x => x.id === id)
  if (!l) return <Empty title="Label not found" action={<Link className="btn-outline" to="/filters">All labels</Link>} />
  return <><PageHeader icon={<Tag size={22} style={{ color: l.color }} />} title={'@' + l.name} subtitle="Tasks with this label across every project." />
    <TaskViews viewKey={'label:' + l.id} tasks={tasks.filter(t => t.labelIds.includes(l.id))} addDefaults={{ labelIds: [l.id] }} defaultSort="date" emptyTitle="No tasks with this label" /></>
}
