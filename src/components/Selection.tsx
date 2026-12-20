import { useEffect, useRef, useState, PointerEvent as RPointerEvent, MouseEvent as RMouseEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { CheckCircle2, CalendarDays, Flag, Tag, FolderInput, Trash2, X, CheckSquare, Sun, Sunrise, CalendarClock, CalendarOff, Square, Minus, Check } from 'lucide-react'
import { Priority } from '../lib/types'
import { useData } from '../lib/store'
import { bulkComplete, bulkDelete, bulkReschedule, bulkPriority, bulkLabels, bulkMove, descendants } from '../lib/actions'
import { useSelection, useRowSelection, toggleSelect, selectRange, clearSelection, pruneSelection, selectAllVisible, getSelection } from '../lib/selection'
import { useToday } from '../lib/selectors'
import { addDays, weekday } from '../lib/dates'
import { cx } from '../lib/util'
import { Menu, MenuItem, MenuSep, Modal, Field, toast, confirmDialog, PRIORITY_COLOR } from './ui'

const LONG_PRESS_MS = 450

/**
 * Selection gestures for a task row or card:
 *  - desktop: Ctrl/⌘-click toggles, Shift-click selects a range, plain click toggles while selecting;
 *  - touch: long-press starts selecting, then taps toggle.
 * Controls marked data-no-select (menus, checkboxes) keep their own behaviour.
 */
export function useSelectGesture(id: string) {
  const { selected, selecting } = useRowSelection(id)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null); const fired = useRef(false); const start = useRef({ x: 0, y: 0 })
  const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  useEffect(() => cancel, [])
  return {
    selected, selecting,
    handlers: {
      onPointerDown: (e: RPointerEvent) => {
        if (e.pointerType === 'mouse') return
        fired.current = false; start.current = { x: e.clientX, y: e.clientY }; cancel()
        timer.current = setTimeout(() => { fired.current = true; toggleSelect(id); navigator.vibrate?.(12) }, LONG_PRESS_MS)
      },
      onPointerMove: (e: RPointerEvent) => { if (timer.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel() },
      onPointerUp: cancel, onPointerCancel: cancel, onPointerLeave: cancel,
      onContextMenu: (e: RMouseEvent) => { if (fired.current || timer.current) e.preventDefault() },
      onClickCapture: (e: RMouseEvent) => {
        if (fired.current) { fired.current = false; e.preventDefault(); e.stopPropagation(); return }
        if ((e.target as HTMLElement).closest('[data-no-select]')) return
        const act = e.shiftKey ? () => selectRange(id) : (e.metaKey || e.ctrlKey || selecting) ? () => toggleSelect(id) : null
        if (act) { e.preventDefault(); e.stopPropagation(); act() }
      },
    },
  }
}

export function SelectBox({ selected, label, onToggle }: { selected: boolean; label: string; onToggle: () => void }) {
  return <button type="button" data-no-select role="checkbox" aria-checked={selected} aria-label={label} onClick={onToggle}
    className={cx('h-[18px] w-[18px] rounded-[5px] border flex items-center justify-center transition-colors shrink-0', selected ? 'bg-ink-50 border-ink-50 text-ink-950' : 'border-ink-500 hover:border-ink-200')} data-testid="select-box">
    {selected && <Check size={13} strokeWidth={3} />}
  </button>
}

/** The floating toolbar for bulk actions. Rendered once; visible while tasks are selected. */
export function BulkBar() {
  const { ids: sel, active } = useSelection(); const tasks = useData('tasks'); const labels = useData('labels'); const today = useToday()
  const loc = useLocation(); const [moving, setMoving] = useState(false); const [pickDate, setPickDate] = useState('')
  useEffect(() => { clearSelection() }, [loc.pathname])
  useEffect(() => { const ids = new Set(tasks.map(t => t.id)); pruneSelection(id => ids.has(id)) }, [tasks])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!getSelection().active || document.querySelector('[role=dialog], [role=menu]')) return // Escape closes those first
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable
      if (e.key === 'Escape') clearSelection()
      else if (!typing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAllVisible() }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  // When the bar closes (action done, Esc, ✕), keep keyboard focus in the page instead of losing it to <body>.
  const wasActive = useRef(false)
  useEffect(() => {
    if (wasActive.current && !active && (!document.activeElement || document.activeElement === document.body)) document.getElementById('main')?.focus({ preventScroll: true })
    wasActive.current = active
  }, [active])
  if (!active) return null
  const ids = [...sel]; const chosen = tasks.filter(t => sel.has(t.id))
  const n = chosen.length; const word = `${n} task${n === 1 ? '' : 's'}`
  const allDone = n > 0 && chosen.every(t => t.completed)
  const done = (msg: string) => toast(msg, { undo: true })

  async function del() {
    const kids = new Set(chosen.flatMap(t => descendants(t.id, tasks).map(d => d.id).filter(id => !sel.has(id)))).size
    const recurring = chosen.some(t => t.recurrence)
    const ok = await confirmDialog({ title: `Delete ${word}?`, danger: true, confirm: `Delete ${word}`,
      body: <>{kids ? <>Their {kids} subtask{kids === 1 ? '' : 's'} will be deleted too. </> : null}{recurring ? 'Recurring tasks lose their whole series. ' : ''}You can undo right after, and restore them later from Activity.</> })
    if (!ok) return
    const removed = bulkDelete(ids); clearSelection(); done(`Deleted ${removed} task${removed === 1 ? '' : 's'}`)
  }
  const date = (d: string | null) => { bulkReschedule(ids, d); done(d ? `Rescheduled ${word}` : `Removed dates from ${word}`) }
  const nextWeek = addDays(today, ((8 - weekday(today)) % 7) || 7)

  return <div className="fixed z-50 left-1/2 -translate-x-1/2 bottom-20 md:bottom-6 w-[min(96vw,760px)] anim-rise" role="toolbar" aria-label="Bulk actions" data-testid="bulk-bar">
    <div className="flex items-center gap-1 rounded-2xl border border-ink-700 bg-ink-900/95 backdrop-blur px-2 py-1.5 shadow-2xl">
      <button className="btn-icon" onClick={clearSelection} aria-label="Clear selection" title="Clear selection (Esc)"><X size={16} /></button>
      <span className="text-sm text-ink-100 font-medium tabular-nums px-1 whitespace-nowrap" data-testid="bulk-count" aria-live="polite">{n}<span className="hidden sm:inline"> selected</span></span>
      {!n && <span className="text-xs text-ink-500 hidden sm:inline">Click tasks to select them · Shift-click selects a range</span>}
      <div className="flex-1 flex items-center justify-end gap-0.5">
        <button disabled={!n} className="btn-ghost !h-9 !px-2 sm:!px-2.5 text-sm" onClick={() => { const r = bulkComplete(ids); clearSelection(); done(r.done === 'reopened' ? `Reopened ${r.count}` : `Completed ${r.count} task${r.count === 1 ? '' : 's'}`) }} aria-label={allDone ? `Reopen ${word}` : `Complete ${word}`} data-testid="bulk-complete">
          <CheckCircle2 size={15} /><span className="hidden sm:inline">{allDone ? 'Reopen' : 'Complete'}</span></button>
        <Menu up align="right" label="Reschedule" trigger={o => <button disabled={!n} className="btn-ghost !h-9 !px-2 sm:!px-2.5 text-sm" onClick={o} aria-label={`Reschedule ${word}`} data-testid="bulk-date"><CalendarDays size={15} /><span className="hidden sm:inline">Date</span></button>}>
          {c => <>
            <MenuItem icon={<Sun size={14} />} onClick={() => { c(); date(today) }}>Today</MenuItem>
            <MenuItem icon={<Sunrise size={14} />} onClick={() => { c(); date(addDays(today, 1)) }}>Tomorrow</MenuItem>
            <MenuItem icon={<CalendarClock size={14} />} onClick={() => { c(); date(nextWeek) }}>Next week</MenuItem>
            <MenuItem icon={<CalendarOff size={14} />} onClick={() => { c(); date(null) }}>No date</MenuItem>
            <MenuSep />
            <form className="flex gap-1 p-1.5" onSubmit={e => { e.preventDefault(); if (pickDate) { c(); date(pickDate) } }}>
              <input type="date" className="input !h-8 text-xs" value={pickDate} onChange={e => setPickDate(e.target.value)} aria-label="Pick a date" />
              <button className="btn-outline !h-8 text-xs" disabled={!pickDate}>Set</button>
            </form>
          </>}
        </Menu>
        <Menu up align="right" label="Priority" trigger={o => <button disabled={!n} className="btn-ghost !h-9 !px-2 sm:!px-2.5 text-sm" onClick={o} aria-label={`Set priority of ${word}`} data-testid="bulk-priority"><Flag size={15} /><span className="hidden sm:inline">Priority</span></button>}>
          {c => ([1, 2, 3, 4] as Priority[]).map(p => <MenuItem key={p} icon={<Flag size={14} style={{ color: PRIORITY_COLOR[p] }} fill={p < 4 ? PRIORITY_COLOR[p] : 'none'} />} onClick={() => { c(); bulkPriority(ids, p); done(`Priority P${p} set on ${word}`) }}>{p === 4 ? 'No priority (P4)' : `Priority ${p}`}</MenuItem>)}
        </Menu>
        <Menu up align="right" label="Labels" trigger={o => <button disabled={!n} className="btn-ghost !h-9 !px-2 sm:!px-2.5 text-sm" onClick={o} aria-label={`Labels for ${word}`} data-testid="bulk-labels"><Tag size={15} /><span className="hidden sm:inline">Labels</span></button>}>
          {() => labels.length === 0 ? <div className="px-3 py-2 text-sm text-ink-400 max-w-[220px]">No labels yet. Create them in Filters &amp; Labels.</div> : labels.map(l => {
            const has = chosen.filter(t => t.labelIds.includes(l.id)).length, all = has === n && n > 0
            return <MenuItem key={l.id} icon={all ? <CheckSquare size={14} /> : has ? <Minus size={14} /> : <Square size={14} />}
              onClick={() => { if (all) { bulkLabels(ids, [], [l.id]); done(`Removed @${l.name} from ${word}`) } else { bulkLabels(ids, [l.id], []); done(`Added @${l.name} to ${word}`) } }}>
              <span style={{ color: l.color }}>@{l.name}</span><span className="ml-auto text-[11px] text-ink-500">{has ? `${has}/${n}` : ''}</span></MenuItem>
          })}
        </Menu>
        <button disabled={!n} className="btn-ghost !h-9 !px-2 sm:!px-2.5 text-sm" onClick={() => setMoving(true)} aria-label={`Move ${word}`} data-testid="bulk-move"><FolderInput size={15} /><span className="hidden sm:inline">Move</span></button>
        <button disabled={!n} className="btn-ghost !h-9 !px-2 sm:!px-2.5 text-sm text-red-400" onClick={del} aria-label={`Delete ${word}`} data-testid="bulk-delete"><Trash2 size={15} /><span className="hidden sm:inline">Delete</span></button>
        <button className="btn-ghost !h-9 !px-2 sm:!px-2.5 text-xs text-ink-400 whitespace-nowrap" onClick={selectAllVisible} aria-label="Select all visible tasks" title="Select all (Ctrl/⌘ + A)" data-testid="bulk-select-all">All</button>
      </div>
    </div>
    {moving && <BulkMoveDialog ids={ids} onClose={() => setMoving(false)} />}
  </div>
}

function BulkMoveDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const projects = useData('projects').filter(p => p.status !== 'archived'), sections = useData('sections')
  const [projectId, setP] = useState<string | null>(null); const [sectionId, setS] = useState<string | null>(null)
  const secs = sections.filter(s => s.projectId === projectId).sort((a, b) => a.order - b.order)
  return <Modal open onClose={onClose} title={`Move ${ids.length} task${ids.length === 1 ? '' : 's'}`} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
    <button className="btn-primary" data-testid="bulk-move-confirm" onClick={() => { const n = bulkMove(ids, projectId, sectionId); if (!n && projectId) { toast('That project no longer exists — it may have been deleted on another device.', { kind: 'err' }); onClose(); return } clearSelection(); toast(`Moved ${n} task${n === 1 ? '' : 's'} to ${projects.find(p => p.id === projectId)?.name ?? 'Inbox'}`, { undo: true }); onClose() }}>Move</button></>}>
    <div className="space-y-4">
      <Field label="Project"><select className="input" value={projectId ?? ''} onChange={e => { setP(e.target.value || null); setS(null) }} data-testid="bulk-move-project"><option value="">Inbox</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      {secs.length > 0 && <Field label="Section"><select className="input" value={sectionId ?? ''} onChange={e => setS(e.target.value || null)}><option value="">No section</option>{secs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
      <p className="text-xs text-ink-500">Subtasks move with their parent task.</p>
    </div>
  </Modal>
}
