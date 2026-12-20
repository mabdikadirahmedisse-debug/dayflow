import { useMemo, useState, ReactNode } from 'react'
import { Plus, MoreHorizontal, Pencil, Trash2, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, List, Columns3, CalendarDays, Table2, CheckCircle2, ArrowUpDown, Eye, EyeOff, CheckSquare } from 'lucide-react'
import { Task, Project, Priority } from '../lib/types'
import { useData, usePrefs } from '../lib/store'
import { moveTask, updateTask, createSection, updateSection, deleteSection, moveSection } from '../lib/actions'
import { sortTasks, SortMode, useToday, useLookups } from '../lib/selectors'
import { addDays, startOfWeek, monthStart, addMonths, parseYMD, MONTHS, WD_SHORT, formatTime, relativeDay } from '../lib/dates'
import { cx } from '../lib/util'
import { openTask, dragTaskId } from '../lib/ui'
import { TaskItem, completeWithToast } from './TaskItem'
import { QuickAddForm } from './QuickAdd'
import { useSelectGesture, SelectBox } from './Selection'
import { startSelecting, toggleSelect, useSelection } from '../lib/selection'
import { Empty, Menu, MenuItem, MenuSep, confirmDialog, toast, Check3, PRIORITY_COLOR, Segmented } from './ui'
import { kv } from '../lib/kv'

export type ViewMode = 'list' | 'board' | 'calendar' | 'table'
interface ViewCfg { view: ViewMode; sort: SortMode; showDone: boolean }
function useViewCfg(key: string, def: Partial<ViewCfg>): [ViewCfg, (p: Partial<ViewCfg>) => void] {
  const k = 'dayflow:view:' + key
  const [cfg, set] = useState<ViewCfg>(() => ({ view: 'list', sort: 'manual', showDone: false, ...def, ...JSON.parse(kv.get(k) ?? '{}') }))
  return [cfg, p => set(c => { const n = { ...c, ...p }; kv.set(k, JSON.stringify(n)); return n })]
}

/** Shared container: every view renders the same underlying task records. */
export function TaskViews({ viewKey, tasks, project, addDefaults, showProject = true, defaultSort = 'manual', defaultView = 'list', emptyTitle, emptyBody, allowManual = true, header }: {
  viewKey: string; tasks: Task[]; project?: Project; addDefaults?: Partial<Task>; showProject?: boolean; defaultSort?: SortMode; defaultView?: ViewMode; emptyTitle: string; emptyBody?: ReactNode; allowManual?: boolean; header?: ReactNode
}) {
  const [cfg, setCfg] = useViewCfg(viewKey, { sort: defaultSort, view: defaultView })
  const visible = cfg.showDone ? tasks.filter(t => !t.archived) : tasks.filter(t => !t.completed && !t.archived)
  return <div>
    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
      <Segmented label="View" value={cfg.view} onChange={v => setCfg({ view: v })} options={[
        { value: 'list', label: <span className="flex items-center gap-1.5"><List size={13} />List</span> },
        { value: 'board', label: <span className="flex items-center gap-1.5"><Columns3 size={13} />Board</span> },
        { value: 'calendar', label: <span className="flex items-center gap-1.5"><CalendarDays size={13} />Calendar</span> },
        { value: 'table', label: <span className="flex items-center gap-1.5"><Table2 size={13} />Table</span> }]} />
      <div className="flex items-center gap-2">
        {header}
        <button className="btn-ghost !h-8 text-xs" onClick={startSelecting} data-testid="select-mode" title="Select several tasks (or Ctrl/⌘-click, Shift-click, or long-press on touch)"><CheckSquare size={13} />Select</button>
        <label className="flex items-center gap-1.5 text-xs text-ink-400"><ArrowUpDown size={13} /><select className="input !h-8 !w-auto text-xs" value={cfg.sort} onChange={e => setCfg({ sort: e.target.value as SortMode })} aria-label="Sort">
          {allowManual && <option value="manual">Manual order</option>}<option value="date">Due date</option><option value="priority">Priority</option><option value="name">Name</option><option value="created">Newest</option></select></label>
        <button className="btn-ghost !h-8 text-xs" onClick={() => setCfg({ showDone: !cfg.showDone })} aria-pressed={cfg.showDone}>{cfg.showDone ? <EyeOff size={13} /> : <Eye size={13} />}{cfg.showDone ? 'Hide completed' : 'Show completed'}</button>
      </div>
    </div>
    {cfg.view === 'list' && <ListView tasks={visible} project={project} sort={cfg.sort} showDone={cfg.showDone} addDefaults={addDefaults} showProject={showProject} emptyTitle={emptyTitle} emptyBody={emptyBody} />}
    {cfg.view === 'board' && <BoardView tasks={visible} project={project} sort={cfg.sort} addDefaults={addDefaults} showProject={showProject} />}
    {cfg.view === 'calendar' && <MonthTasks tasks={visible} addDefaults={addDefaults} />}
    {cfg.view === 'table' && <TableView tasks={visible} showDone={cfg.showDone} />}
  </div>
}

/** Nested task tree: roots + their subtasks (from the full task set). */
export function TaskTree({ roots, sort, showDone, showProject, dropCtx, depth = 0 }: { roots: Task[]; sort: SortMode; showDone: boolean; showProject?: boolean; dropCtx?: { projectId: string | null; sectionId: string | null } | null; depth?: number }) {
  const all = useData('tasks')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const kidsOf = (id: string) => all.filter(t => t.parentId === id && !t.archived && (showDone || !t.completed))
  const manual = sort === 'manual' && !!dropCtx
  return <>{sortTasks(roots, sort).map(t => {
    const kids = kidsOf(t.id); const allKids = all.filter(k => k.parentId === t.id && !k.archived)
    const open = !collapsed.has(t.id)
    return <div key={t.id}>
      <TaskItem task={t} depth={depth} showProject={showProject} childCount={allKids.length} doneChildren={allKids.filter(k => k.completed).length}
        collapsed={!open} onToggleCollapse={() => setCollapsed(s => { const n = new Set(s); n.has(t.id) ? n.delete(t.id) : n.add(t.id); return n })}
        onDropBefore={manual ? id => moveTask(id, { projectId: t.projectId, sectionId: t.sectionId, parentId: t.parentId, beforeId: t.id }) : undefined}
        onDropInto={dropCtx !== undefined ? id => { moveTask(id, { projectId: t.projectId, sectionId: null, parentId: t.id }); toast('Made into a subtask', { undo: true }) } : undefined} />
      {open && kids.length > 0 && <TaskTree roots={kids} sort={sort === 'manual' ? 'manual' : sort} showDone={showDone} showProject={false} dropCtx={dropCtx ? { projectId: t.projectId, sectionId: null } : null} depth={depth + 1} />}
    </div>
  })}</>
}

function AddRow({ defaults, label = 'Add task' }: { defaults?: Partial<Task>; label?: string }) {
  const [open, setOpen] = useState(false)
  if (open) return <div className="py-3"><QuickAddForm defaults={defaults} compact onDone={t => { if (!t) setOpen(false) }} /></div>
  return <button className="w-full flex items-center gap-2.5 py-2.5 pl-2 text-sm text-ink-500 hover:text-ink-100 group" onClick={() => setOpen(true)} data-testid="add-row">
    <span className="h-[18px] w-[18px] rounded-full flex items-center justify-center group-hover:bg-ink-50 group-hover:text-ink-950 transition-colors"><Plus size={14} /></span>{label}
  </button>
}
function DropZone({ onDrop, children, className }: { onDrop: (id: string) => void; children: ReactNode; className?: string }) {
  const [over, setOver] = useState(false)
  return <div className={cx(className, over && 'drop-into rounded-lg')} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
    onDrop={e => { e.preventDefault(); setOver(false); const id = e.dataTransfer.getData('text/plain') || dragTaskId; if (id) onDrop(id) }}>{children}</div>
}

function ListView({ tasks, project, sort, showDone, addDefaults, showProject, emptyTitle, emptyBody }: { tasks: Task[]; project?: Project; sort: SortMode; showDone: boolean; addDefaults?: Partial<Task>; showProject: boolean; emptyTitle: string; emptyBody?: ReactNode }) {
  const sections = useData('sections')
  const ids = new Set(tasks.map(t => t.id))
  const roots = tasks.filter(t => !t.parentId || !ids.has(t.parentId))
  const [newSec, setNewSec] = useState<string | null>(null)
  if (!project) return <div>
    {roots.length === 0 ? <Empty icon={<CheckCircle2 size={20} />} title={emptyTitle} body={emptyBody} /> : <TaskTree roots={roots} sort={sort} showDone={showDone} showProject={showProject} />}
    {addDefaults && <AddRow defaults={addDefaults} />}
  </div>
  const secs = sections.filter(s => s.projectId === project.id).sort((a, b) => a.order - b.order)
  // A section deleted on another device leaves its tasks with an unknown sectionId: show them unsectioned.
  const known = new Set(secs.map(x => x.id)); const secOf = (t: Task) => t.parentId || !t.sectionId || !known.has(t.sectionId) ? null : t.sectionId
  const inSec = (sid: string | null) => roots.filter(t => secOf(t) === sid)
  return <div className="space-y-6">
    <DropZone onDrop={id => moveTask(id, { projectId: project.id, sectionId: null })}>
      {inSec(null).length === 0 && secs.length === 0 && <Empty icon={<CheckCircle2 size={20} />} title={emptyTitle} body={emptyBody} />}
      <TaskTree roots={inSec(null)} sort={sort} showDone={showDone} dropCtx={{ projectId: project.id, sectionId: null }} />
      <AddRow defaults={{ ...addDefaults, projectId: project.id, sectionId: null }} />
    </DropZone>
    {secs.map(s => <DropZone key={s.id} onDrop={id => moveTask(id, { projectId: project.id, sectionId: s.id })}>
      <SectionHeader id={s.id} name={s.name} count={inSec(s.id).length} />
      <TaskTree roots={inSec(s.id)} sort={sort} showDone={showDone} dropCtx={{ projectId: project.id, sectionId: s.id }} />
      <AddRow defaults={{ ...addDefaults, projectId: project.id, sectionId: s.id }} />
    </DropZone>)}
    {newSec === null ? <button className="w-full flex items-center gap-3 text-xs text-ink-500 hover:text-ink-100 py-2" onClick={() => setNewSec('')}><span className="h-px flex-1 bg-ink-800" />+ Add section<span className="h-px flex-1 bg-ink-800" /></button>
      : <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (newSec.trim()) { createSection(project.id, newSec.trim()); setNewSec(null) } }}><input autoFocus className="input" placeholder="Section name" value={newSec} onChange={e => setNewSec(e.target.value)} /><button className="btn-primary">Add</button><button type="button" className="btn-ghost" onClick={() => setNewSec(null)}>Cancel</button></form>}
  </div>
}
function SectionHeader({ id, name, count }: { id: string; name: string; count: number }) {
  const [edit, setEdit] = useState<string | null>(null)
  const tasks = useData('tasks')
  async function del() {
    const n = tasks.filter(t => t.sectionId === id).length
    const v = await confirmDialog({ title: `Delete section “${name}”?`, body: n ? `It contains ${n} task${n > 1 ? 's' : ''}. Keep them in the project (without a section), or delete them too.` : 'This section is empty.', choices: n ? [{ label: 'Keep tasks', value: 'keep' }, { label: 'Delete tasks too', value: 'delete', danger: true }] : [{ label: 'Delete', value: 'keep', danger: true }] })
    if (v) { deleteSection(id, v as 'keep' | 'delete'); toast('Section deleted', { undo: true }) }
  }
  if (edit !== null) return <form className="flex gap-2 mb-1" onSubmit={e => { e.preventDefault(); if (edit.trim()) updateSection(id, { name: edit.trim() }); setEdit(null) }}><input autoFocus className="input" value={edit} onChange={e => setEdit(e.target.value)} onBlur={() => { if (edit.trim()) updateSection(id, { name: edit.trim() }); setEdit(null) }} /></form>
  return <div className="flex items-center justify-between border-b border-ink-700 pb-1.5 mb-1 group">
    <div className="text-sm font-semibold text-ink-100">{name} <span className="text-ink-500 font-normal ml-1">{count}</span></div>
    <Menu label="Section actions" trigger={o => <button className="btn-icon md:opacity-0 group-hover:opacity-100" onClick={o} aria-label={`Section ${name} actions`}><MoreHorizontal size={15} /></button>}>
      {c => <><MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setEdit(name) }}>Rename</MenuItem><MenuItem icon={<ArrowUp size={14} />} onClick={() => { c(); moveSection(id, -1) }}>Move up</MenuItem><MenuItem icon={<ArrowDown size={14} />} onClick={() => { c(); moveSection(id, 1) }}>Move down</MenuItem><MenuSep /><MenuItem danger icon={<Trash2 size={14} />} onClick={() => { c(); del() }}>Delete section</MenuItem></>}
    </Menu>
  </div>
}

// ---------- Board ----------
function BoardView({ tasks, project, sort, addDefaults, showProject }: { tasks: Task[]; project?: Project; sort: SortMode; addDefaults?: Partial<Task>; showProject: boolean }) {
  const sections = useData('sections')
  const roots = tasks.filter(t => !t.parentId)
  const cols: { key: string; title: string; color?: string; items: Task[]; onDrop: (id: string, beforeId?: string) => void; defaults: Partial<Task> }[] = project
    ? [{ id: null as string | null, name: 'No section' }, ...sections.filter(s => s.projectId === project.id).sort((a, b) => a.order - b.order)].map(s => ({
        key: s.id ?? 'none', title: s.name, items: sortTasks(roots.filter(t => (t.sectionId && sections.some(x => x.id === t.sectionId && x.projectId === project.id) ? t.sectionId : null) === s.id), sort),
        onDrop: (id, beforeId) => moveTask(id, { projectId: project.id, sectionId: s.id, beforeId }), defaults: { ...addDefaults, projectId: project.id, sectionId: s.id } }))
    : ([1, 2, 3, 4] as Priority[]).map(p => ({ key: 'p' + p, title: p === 4 ? 'No priority' : `Priority ${p}`, color: PRIORITY_COLOR[p], items: sortTasks(roots.filter(t => t.priority === p), sort),
        onDrop: (id: string) => { updateTask(id, { priority: p }); toast(`Set to P${p}`, { undo: true }) }, defaults: { ...addDefaults, priority: p } }))
  return <div className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1 snap-x" data-testid="board">
    {cols.map(c => <DropZone key={c.key} onDrop={id => c.onDrop(id)} className="w-[290px] shrink-0 snap-start">
      <div className="flex items-center gap-2 mb-3 px-1"><span className="h-2 w-2 rounded-full" style={{ background: c.color ?? 'rgb(var(--c-500))' }} /><span className="text-sm font-semibold text-ink-100">{c.title}</span><span className="text-xs text-ink-500">{c.items.length}</span></div>
      <div className="space-y-2 min-h-[60px]">
        {c.items.map(t => <BoardCard key={t.id} t={t} showProject={showProject} onDropBefore={id => c.onDrop(id, t.id)} />)}
      </div>
      <div className="mt-2"><AddRow defaults={c.defaults} /></div>
    </DropZone>)}
  </div>
}
function BoardCard({ t, showProject, onDropBefore }: { t: Task; showProject: boolean; onDropBefore: (id: string) => void }) {
  const today = useToday(); const prefs = usePrefs(); const lk = useLookups(); const all = useData('tasks')
  const [over, setOver] = useState(false)
  const { selected, selecting, handlers } = useSelectGesture(t.id)
  const kids = all.filter(k => k.parentId === t.id && !k.archived)
  return <div {...handlers} data-task-id={t.id} style={{ WebkitTouchCallout: 'none' }} draggable={!selecting} onDragStart={e => e.dataTransfer.setData('text/plain', t.id)} onDragOver={e => { e.preventDefault(); e.stopPropagation(); setOver(true) }} onDragLeave={() => setOver(false)}
    onDrop={e => { e.preventDefault(); e.stopPropagation(); setOver(false); const id = e.dataTransfer.getData('text/plain'); if (id && id !== t.id) onDropBefore(id) }}
    className={cx('card !rounded-xl p-3 cursor-grab active:cursor-grabbing hover:border-ink-600 transition-colors', over && 'drop-before', t.completed && !selected && 'opacity-50', selected && '!border-ink-300 bg-ink-800/70', selecting && 'select-none')} data-testid="board-card">
    <div className="flex gap-2.5 items-start">
      <div className="mt-0.5" data-no-select>{selecting ? <SelectBox selected={selected} label={`Select ${t.title}`} onToggle={() => toggleSelect(t.id)} /> : <Check3 checked={t.completed} priority={t.priority} onChange={() => completeWithToast(t)} label={`Complete ${t.title}`} size={16} />}</div>
      <button className="text-left text-sm text-ink-100 flex-1 min-w-0 break-words" onClick={() => openTask(t.id)}>{t.title}</button>
    </div>
    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 pl-[26px] text-[11px] text-ink-500 empty:hidden">
      {t.dueDate && <span className={t.dueDate < today ? 'text-red-400' : ''}>{relativeDay(t.dueDate, today, prefs.dateFormat)}{t.dueTime && ' ' + formatTime(t.dueTime)}</span>}
      {kids.length > 0 && <span>{kids.filter(k => k.completed).length}/{kids.length} subtasks</span>}
      {t.labelIds.map(id => lk.label.get(id) && <span key={id} style={{ color: lk.label.get(id)!.color }}>@{lk.label.get(id)!.name}</span>)}
      {showProject && <span>{lk.projectName(t.projectId)}</span>}
    </div>
  </div>
}

// ---------- Calendar (month grid of tasks; drag to reschedule) ----------
export function MonthTasks({ tasks, addDefaults }: { tasks: Task[]; addDefaults?: Partial<Task> }) {
  const today = useToday(); const prefs = usePrefs()
  const [cursor, setCursor] = useState(monthStart(today))
  const [y, m] = parseYMD(cursor)
  const gridStart = startOfWeek(cursor, prefs.weekStart)
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const byDay = useMemo(() => { const o: Record<string, Task[]> = {}; for (const t of tasks) if (t.dueDate) (o[t.dueDate] ??= []).push(t); return o }, [tasks])
  const undated = tasks.filter(t => !t.dueDate && !t.parentId)
  const [adding, setAdding] = useState<string | null>(null)
  return <div>
    <div className="flex items-center justify-between mb-3">
      <div className="text-lg font-semibold text-ink-50">{MONTHS[m - 1]} {y}</div>
      <div className="flex gap-1"><button className="btn-icon" aria-label="Previous month" onClick={() => setCursor(addMonths(cursor, -1))}><ChevronLeft size={16} /></button><button className="btn-ghost !h-8 text-xs" onClick={() => setCursor(monthStart(today))}>Today</button><button className="btn-icon" aria-label="Next month" onClick={() => setCursor(addMonths(cursor, 1))}><ChevronRight size={16} /></button></div>
    </div>
    <div className="grid grid-cols-7 text-[11px] uppercase tracking-widest text-ink-500 mb-1">{Array.from({ length: 7 }, (_, i) => <div key={i} className="px-2 py-1">{WD_SHORT[(prefs.weekStart + i) % 7]}</div>)}</div>
    <div className="grid grid-cols-7 border-l border-t border-ink-800 rounded-lg overflow-hidden">
      {days.map(d => <DropZone key={d} onDrop={id => { updateTask(id, { dueDate: d }, 'Task rescheduled'); toast(`Moved to ${relativeDay(d, today, prefs.dateFormat)}`, { undo: true }) }} className={cx('min-h-[92px] md:min-h-[110px] border-r border-b border-ink-800 p-1 md:p-1.5', d.slice(0, 7) !== cursor.slice(0, 7) && 'bg-ink-900/40')}>
        <button className={cx('text-xs mb-1 h-6 w-6 rounded-full', d === today ? 'bg-ink-50 text-ink-950 font-semibold' : 'text-ink-400 hover:bg-ink-800')} onClick={() => setAdding(d)} aria-label={`Add task on ${d}`}>{Number(d.slice(8))}</button>
        <div className="space-y-0.5">
          {(byDay[d] ?? []).slice(0, 4).map(t => <button key={t.id} draggable onDragStart={e => e.dataTransfer.setData('text/plain', t.id)} onClick={() => openTask(t.id)} className={cx('w-full text-left truncate text-[11px] px-1.5 py-0.5 rounded border-l-2 bg-ink-800/80 hover:bg-ink-700', t.completed && 'line-through opacity-50')} style={{ borderColor: PRIORITY_COLOR[t.priority] }}>{t.dueTime && <span className="text-ink-500">{t.dueTime} </span>}{t.title}</button>)}
          {(byDay[d]?.length ?? 0) > 4 && <div className="text-[10px] text-ink-500 px-1">+{byDay[d].length - 4} more</div>}
        </div>
      </DropZone>)}
    </div>
    {undated.length > 0 && <div className="mt-4"><div className="label">No date — drag onto a day</div><div className="flex flex-wrap gap-1.5">{undated.slice(0, 30).map(t => <button key={t.id} draggable onDragStart={e => e.dataTransfer.setData('text/plain', t.id)} onClick={() => openTask(t.id)} className="chip !h-7 !px-2.5 hover:border-ink-500">{t.title}</button>)}</div></div>}
    {adding && <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-6" onClick={() => setAdding(null)}><div className="w-full sm:max-w-xl bg-ink-900 border border-ink-700 rounded-t-2xl sm:rounded-2xl p-4" onClick={e => e.stopPropagation()}><div className="text-sm text-ink-400 mb-2">New task on {relativeDay(adding, today, prefs.dateFormat)}</div><QuickAddForm compact defaults={{ ...addDefaults, dueDate: adding }} onDone={() => setAdding(null)} /></div></div>}
  </div>
}

// ---------- Table ----------
function TableView({ tasks, showDone }: { tasks: Task[]; showDone: boolean }) {
  const projects = useData('projects'); const lk = useLookups(); const today = useToday(); const { ids: sel, active: selecting } = useSelection()
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: 'due', dir: 1 })
  const val = (t: Task, k: string): string | number => k === 'title' ? t.title.toLowerCase() : k === 'project' ? lk.projectName(t.projectId) : k === 'due' ? (t.dueDate ?? '9999') + (t.dueTime ?? '') : k === 'priority' ? t.priority : k === 'status' ? Number(t.completed) : t.updatedAt
  const rows = [...tasks].sort((a, b) => { const x = val(a, sort.k), y = val(b, sort.k); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir })
  const H = ({ k, children, className }: { k: string; children: ReactNode; className?: string }) => <th className={cx('text-left font-medium px-3 py-2 cursor-pointer select-none hover:text-ink-100 whitespace-nowrap', className)} onClick={() => setSort(s => ({ k, dir: s.k === k ? (s.dir * -1) as 1 | -1 : 1 }))} aria-sort={sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>{children}{sort.k === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</th>
  if (!rows.length) return <Empty title="Nothing to show" body={showDone ? undefined : 'Completed tasks are hidden.'} />
  return <div className="overflow-x-auto card !rounded-xl" data-testid="table">
    <table className="w-full text-sm min-w-[760px]">
      <thead className="text-[11px] uppercase tracking-wider text-ink-500 border-b border-ink-800"><tr><th className="w-10" /><H k="title">Task</H><H k="project">Project</H><H k="due">Due</H><th className="text-left font-medium px-3 py-2">Time</th><H k="priority">Priority</H><th className="text-left font-medium px-3 py-2">Labels</th><H k="updated">Updated</H></tr></thead>
      <tbody>{rows.map(t => <tr key={t.id} data-task-id={t.id} className={cx('border-b border-ink-800/60', sel.has(t.id) ? 'bg-ink-800/70' : 'hover:bg-ink-900/60')}>
        <td className="pl-3">{selecting ? <SelectBox selected={sel.has(t.id)} label={`Select ${t.title}`} onToggle={() => toggleSelect(t.id)} /> : <Check3 checked={t.completed} priority={t.priority} onChange={() => completeWithToast(t)} label={`Complete ${t.title}`} size={16} />}</td>
        <td className="px-3 py-1.5"><input className={cx('w-full bg-transparent outline-none focus:bg-ink-800 rounded px-1 py-1', t.completed && 'line-through text-ink-500')} defaultValue={t.title} key={t.title} onBlur={e => { const v = e.target.value.trim(); if (v && v !== t.title) updateTask(t.id, { title: v }); else e.target.value = t.title }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} aria-label="Title" />{t.parentId && <span className="text-[10px] text-ink-500 px-1">subtask</span>}</td>
        <td className="px-3"><select className="bg-transparent text-ink-300 outline-none text-sm max-w-[150px]" value={t.projectId ?? ''} onChange={e => updateTask(t.id, { projectId: e.target.value || null })} aria-label="Project"><option value="">Inbox</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
        <td className="px-3"><input type="date" className={cx('bg-transparent outline-none text-sm', t.dueDate && t.dueDate < today && !t.completed ? 'text-red-400' : 'text-ink-300')} value={t.dueDate ?? ''} onChange={e => updateTask(t.id, { dueDate: e.target.value || null })} aria-label="Due date" /></td>
        <td className="px-3"><input type="time" className="bg-transparent outline-none text-sm text-ink-300" value={t.dueTime ?? ''} onChange={e => updateTask(t.id, { dueTime: e.target.value || null })} aria-label="Due time" /></td>
        <td className="px-3"><select className="bg-transparent outline-none text-sm" style={{ color: PRIORITY_COLOR[t.priority] }} value={t.priority} onChange={e => updateTask(t.id, { priority: Number(e.target.value) as Priority })} aria-label="Priority">{[1, 2, 3, 4].map(p => <option key={p} value={p}>P{p}</option>)}</select></td>
        <td className="px-3 text-xs text-ink-400">{t.labelIds.map(id => lk.labelName(id)).filter(Boolean).map(n => '@' + n).join(' ')}</td>
        <td className="px-3 text-xs text-ink-500 whitespace-nowrap">{t.updatedAt.slice(0, 10)}</td>
      </tr>)}</tbody>
    </table>
  </div>
}
