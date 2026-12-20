import { memo, useState } from 'react'
import { Calendar, Repeat, MessageSquare, GitBranch, Bell, MoreHorizontal, ChevronRight, ChevronDown, GripVertical, Flag, Copy, Trash2, Archive, ArrowUp, ArrowDown, Pencil, CalendarClock, CheckSquare, Sun, Sunrise, CalendarOff, FolderInput, Link2 } from 'lucide-react'
import { Task } from '../lib/types'
import { toggleComplete, deleteTask, duplicateTask, archiveTask, updateTask, nudgeTask } from '../lib/actions'
import { useLookups, useToday } from '../lib/selectors'
import { relativeDay, formatTime, addDays, todayIn, weekday } from '../lib/dates'
import { usePrefs, getState } from '../lib/store'
import { describeRecurrence } from '../lib/recur'
import { openTask, setDragTask } from '../lib/ui'
import { cx } from '../lib/util'
import { Check3, Menu, MenuItem, MenuSep, toast, confirmDialog, PRIORITY_COLOR } from './ui'
import { MoveDialog } from './MoveDialog'
import { useSelectGesture, SelectBox } from './Selection'
import { toggleSelect } from '../lib/selection'

export function completeWithToast(t: Task) {
  const r = toggleComplete(t.id)
  const s = getState()
  if (r === 'rescheduled') {
    const next = s.data.tasks.find(x => x.id === t.id)?.dueDate
    toast(next ? `Completed — next occurrence ${relativeDay(next, todayIn(s.prefs.timezone), s.prefs.dateFormat)}` : 'Completed', { undo: true })
  } else if (r === 'completed') toast('Task completed', { undo: true })
  else if (r === 'reopened') toast('Task reopened', { undo: true })
}

export async function confirmDeleteTask(t: Task) {
  const kids = getState().data.tasks.filter(x => x.parentId === t.id).length
  const ok = await confirmDialog({ title: 'Delete task?', body: <>“{t.title}”{kids ? ` and its ${kids} subtask${kids > 1 ? 's' : ''}` : ''} will be deleted. {t.recurrence ? 'This removes the whole recurring series. To skip just this occurrence, complete it instead. ' : ''}You can undo right after.</>, confirm: 'Delete', danger: true })
  if (ok) { deleteTask(t.id); toast('Task deleted', { undo: true }) }
}

interface Props {
  task: Task; depth?: number; childCount?: number; doneChildren?: number; collapsed?: boolean; onToggleCollapse?: () => void
  showProject?: boolean; draggable?: boolean; onDropBefore?: (dragId: string) => void; onDropInto?: (dragId: string) => void; compact?: boolean
}
export const TaskItem = memo(function TaskItem({ task: t, depth = 0, childCount = 0, doneChildren = 0, collapsed, onToggleCollapse, showProject, draggable = true, onDropBefore, onDropInto, compact }: Props) {
  const today = useToday(); const prefs = usePrefs(); const lk = useLookups()
  const [drop, setDrop] = useState<'before' | 'into' | null>(null)
  const [moving, setMoving] = useState(false)
  const { selected, selecting, handlers } = useSelectGesture(t.id)
  const overdue = !!t.dueDate && t.dueDate < today && !t.completed
  const project = t.projectId ? lk.project.get(t.projectId) : null
  const section = t.sectionId ? lk.section.get(t.sectionId) : null
  const reschedule = (d: string | null) => { updateTask(t.id, { dueDate: d, ...(d ? {} : { dueTime: null, recurrence: null }) }, 'Task rescheduled'); toast(d ? `Moved to ${relativeDay(d, today, prefs.dateFormat)}` : 'Date removed', { undo: true }) }

  return <div
    className={cx('group relative flex items-start gap-2.5 py-2.5 pr-2 border-b border-ink-800/70 transition-colors', selected ? 'bg-ink-800/70' : 'hover:bg-ink-900/60', drop === 'before' && 'drop-before', drop === 'into' && 'drop-into', t.completed && !selected && 'opacity-55', selecting && 'select-none')}
    style={{ paddingLeft: 8 + depth * 26, WebkitTouchCallout: 'none' }}
    {...handlers}
    data-task-id={t.id} aria-selected={selecting ? selected : undefined}
    draggable={draggable && !selecting}
    onDragStart={e => { setDragTask(t.id); e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move' }}
    onDragEnd={() => setDragTask(null)}
    onDragOver={e => { if (!onDropBefore && !onDropInto) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); const into = onDropInto && e.clientX - r.left > 80 + depth * 26 && e.clientY - r.top > r.height * 0.35; setDrop(into ? 'into' : 'before') }}
    onDragLeave={() => setDrop(null)}
    onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); const mode = drop; setDrop(null); if (!id || id === t.id) return; if (mode === 'into') onDropInto?.(id); else onDropBefore?.(id) }}
    data-testid="task-row"
  >
    {draggable && <GripVertical size={14} className="absolute left-0 top-3.5 text-ink-600 opacity-0 group-hover:opacity-100 cursor-grab hidden md:block" style={{ left: depth * 26 - 6 }} aria-hidden />}
    {childCount > 0 ? <button data-no-select className="mt-0.5 -ml-1 text-ink-500 hover:text-ink-100" onClick={onToggleCollapse} aria-label={collapsed ? 'Expand subtasks' : 'Collapse subtasks'}>{collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</button> : <span className="w-[10px] -ml-1" />}
    <div className="mt-0.5" data-no-select>{selecting ? <SelectBox selected={selected} label={`Select ${t.title}`} onToggle={() => toggleSelect(t.id)} /> : <Check3 checked={t.completed} priority={t.priority} onChange={() => completeWithToast(t)} label={`${t.completed ? 'Reopen' : 'Complete'} ${t.title}`} />}</div>
    <button className="flex-1 min-w-0 text-left" onClick={() => openTask(t.id)} aria-label={`Open ${t.title}`}>
      <div className={cx('text-[14px] leading-snug text-ink-100 break-words', t.completed && 'line-through text-ink-500')}>{t.title}</div>
      {!compact && t.description && <div className="text-xs text-ink-500 mt-0.5 line-clamp-1">{t.description}</div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11.5px] text-ink-500 empty:hidden">
        {t.dueDate && <span className={cx('inline-flex items-center gap-1', overdue ? 'text-red-400' : t.dueDate === today ? 'text-accent' : '')}><Calendar size={11} />{relativeDay(t.dueDate, today, prefs.dateFormat)}{t.dueTime && ` ${formatTime(t.dueTime)}`}</span>}
        {t.recurrence && <span className="inline-flex items-center gap-1" title={describeRecurrence(t.recurrence)}><Repeat size={11} />{compact ? '' : describeRecurrence(t.recurrence).replace('Every ', 'every ')}</span>}
        {childCount > 0 && <span className="inline-flex items-center gap-1"><GitBranch size={11} />{doneChildren}/{childCount}</span>}
        {t.comments.length > 0 && <span className="inline-flex items-center gap-1"><MessageSquare size={11} />{t.comments.length}</span>}
        {t.links.length > 0 && <span className="inline-flex items-center gap-1"><Link2 size={11} />{t.links.length}</span>}
        {t.reminders.length > 0 && <Bell size={11} aria-label="Has reminder" />}
        {t.labelIds.map(id => { const l = lk.label.get(id); return l ? <span key={id} className="inline-flex items-center gap-1" style={{ color: l.color }}>@{l.name}</span> : null })}
        {showProject && <span className="inline-flex items-center gap-1.5 ml-auto"><span className="h-2 w-2 rounded-full" style={{ background: project?.color ?? 'rgb(var(--c-500))' }} />{project?.name ?? 'Inbox'}{section ? ` / ${section.name}` : ''}</span>}
      </div>
    </button>
    {!selecting && <div className="flex items-center opacity-100 md:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity" data-no-select>
      <Menu label="Task actions" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Actions for ${t.title}`}><MoreHorizontal size={16} /></button>}>
        {close => <>
          <MenuItem icon={<Pencil size={14} />} onClick={() => { close(); openTask(t.id) }}>Edit</MenuItem>
          <MenuItem icon={<CheckSquare size={14} />} onClick={() => { close(); toggleSelect(t.id) }}>Select</MenuItem>
          <div className="px-2.5 pt-2 pb-1 text-[10px] uppercase tracking-widest text-ink-500">Date</div>
          <div className="flex gap-1 px-1.5 pb-1">
            {[{ i: <Sun size={14} />, l: 'Today', d: today }, { i: <Sunrise size={14} />, l: 'Tomorrow', d: addDays(today, 1) }, { i: <CalendarClock size={14} />, l: 'Next week', d: addDays(today, ((8 - weekday(today)) % 7) || 7) }, { i: <CalendarOff size={14} />, l: 'No date', d: null }].map(o =>
              <button key={o.l} title={o.l} aria-label={o.l} className="btn-icon flex-1" onClick={() => { close(); reschedule(o.d) }}>{o.i}</button>)}
          </div>
          <div className="px-2.5 pt-1 pb-1 text-[10px] uppercase tracking-widest text-ink-500">Priority</div>
          <div className="flex gap-1 px-1.5 pb-1">{([1, 2, 3, 4] as const).map(p => <button key={p} aria-label={`Priority ${p}`} title={`P${p}`} className={cx('btn-icon flex-1', t.priority === p && 'bg-ink-800')} onClick={() => { close(); updateTask(t.id, { priority: p }) }}><Flag size={14} style={{ color: PRIORITY_COLOR[p] }} fill={p < 4 ? PRIORITY_COLOR[p] : 'none'} /></button>)}</div>
          <MenuSep />
          <MenuItem icon={<FolderInput size={14} />} onClick={() => { close(); setMoving(true) }}>Move to…</MenuItem>
          <MenuItem icon={<ArrowUp size={14} />} onClick={() => { close(); nudgeTask(t.id, -1) }}>Move up</MenuItem>
          <MenuItem icon={<ArrowDown size={14} />} onClick={() => { close(); nudgeTask(t.id, 1) }}>Move down</MenuItem>
          <MenuItem icon={<Copy size={14} />} onClick={() => { close(); duplicateTask(t.id); toast('Task duplicated', { undo: true }) }}>Duplicate</MenuItem>
          <MenuItem icon={<Archive size={14} />} onClick={() => { close(); archiveTask(t.id, !t.archived); toast(t.archived ? 'Task restored' : 'Task archived', { undo: true }) }}>{t.archived ? 'Unarchive' : 'Archive'}</MenuItem>
          <MenuSep />
          <MenuItem danger icon={<Trash2 size={14} />} onClick={() => { close(); confirmDeleteTask(t) }}>Delete</MenuItem>
        </>}
      </Menu>
    </div>}
    {moving && <MoveDialog task={t} onClose={() => setMoving(false)} />}
  </div>
})
