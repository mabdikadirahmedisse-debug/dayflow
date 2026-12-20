import { useState, useEffect } from 'react'
import { Calendar, Clock, Flag, Hash, Tag, Repeat, Bell, Plus, Trash2, ArrowUp, ArrowDown, MessageSquare, Link2, Copy, Archive, ChevronRight, X, FileText, Timer, History } from 'lucide-react'
import { Task, Priority, Reminder } from '../lib/types'
import { useData, usePrefs, useStore } from '../lib/store'
import { updateTask, duplicateTask, archiveTask, createTask, nudgeTask, createLabel } from '../lib/actions'
import { useToday } from '../lib/selectors'
import { describeRecurrence } from '../lib/recur'
import { parseQuickAdd } from '../lib/nlp'
import { formatDate, formatTime, relativeDay, nowTimeIn } from '../lib/dates'
import { openTask, useUI } from '../lib/ui'
import { uid, nowISO, cx, safeHref } from '../lib/util'
import { Modal, Check3, toast, PRIORITY_COLOR, PRIORITY_LABEL } from './ui'
import { completeWithToast, confirmDeleteTask } from './TaskItem'
import { RecurrenceEditor } from './RecurrenceEditor'
import { useNavigate, Link } from 'react-router-dom'

const REL_OPTIONS = [{ m: 0, l: 'At due time' }, { m: 5, l: '5 minutes before' }, { m: 15, l: '15 minutes before' }, { m: 30, l: '30 minutes before' }, { m: 60, l: '1 hour before' }, { m: 120, l: '2 hours before' }, { m: 1440, l: '1 day before' }, { m: 2880, l: '2 days before' }]
export const reminderText = (r: Reminder) => r.at ? `On ${new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : REL_OPTIONS.find(o => o.m === r.minutesBefore)?.l ?? `${r.minutesBefore} min before`

export function TaskDetailModal() {
  const { taskId } = useUI()
  const task = useStore(s => taskId ? s.data.tasks.find(t => t.id === taskId) : undefined)
  useEffect(() => { if (taskId && !task) openTask(null) }, [taskId, task])
  return <Modal open={!!task} onClose={() => openTask(null)} wide="xl" label="Task details" title={task ? <Breadcrumb t={task} /> : ''}>{task && <TaskDetail key={task.id} t={task} />}</Modal>
}
function Breadcrumb({ t }: { t: Task }) {
  const projects = useData('projects'), sections = useData('sections'), tasks = useData('tasks')
  const parent = t.parentId ? tasks.find(x => x.id === t.parentId) : null
  return <div className="flex items-center gap-1.5 text-sm text-ink-400 font-normal">
    <span className="h-2 w-2 rounded-full" style={{ background: projects.find(p => p.id === t.projectId)?.color ?? 'rgb(var(--c-500))' }} />
    {projects.find(p => p.id === t.projectId)?.name ?? 'Inbox'}
    {t.sectionId && <><ChevronRight size={12} />{sections.find(s => s.id === t.sectionId)?.name}</>}
    {parent && <><ChevronRight size={12} /><button className="hover:text-ink-100 underline-offset-2 hover:underline truncate max-w-[160px]" onClick={() => openTask(parent.id)}>{parent.title}</button></>}
  </div>
}

function TaskDetail({ t }: { t: Task }) {
  const projects = useData('projects'), sections = useData('sections'), labels = useData('labels'), all = useData('tasks'), completions = useData('completions'), notes = useData('notes')
  const prefs = usePrefs(); const today = useToday(); const nav = useNavigate()
  const [title, setTitle] = useState(t.title), [desc, setDesc] = useState(t.description)
  const [showRec, setShowRec] = useState(false)
  const [newSub, setNewSub] = useState(''), [comment, setComment] = useState(''), [link, setLink] = useState('')
  const [labelQ, setLabelQ] = useState('')
  const [absAt, setAbsAt] = useState('')
  const subs = all.filter(x => x.parentId === t.id && !x.archived).sort((a, b) => a.order - b.order)
  const secs = sections.filter(s => s.projectId === t.projectId)
  const history = completions.filter(c => c.taskId === t.id).sort((a, b) => b.at.localeCompare(a.at))
  const up = (p: Partial<Task>, label?: string) => updateTask(t.id, p, label)
  const saveTitle = () => { const v = title.trim(); if (v && v !== t.title) up({ title: v }); else setTitle(t.title) }
  const saveDesc = () => { if (desc !== t.description) up({ description: desc }) }

  function addSub() {
    const v = newSub.trim(); if (!v) return
    const p = parseQuickAdd(v, { today, nowTime: nowTimeIn(prefs.timezone), projects: [], labels })
    createTask({ title: p.title || v, parentId: t.id, projectId: t.projectId, sectionId: null, dueDate: p.dueDate, dueTime: p.dueTime, priority: p.priority ?? 4, labelIds: p.labelIds })
    setNewSub('')
  }
  const addReminder = (r: Omit<Reminder, 'id'>) => { up({ reminders: [...t.reminders, { id: uid(), ...r }] }, 'Reminder added'); toast('Reminder added') }

  return <div className="grid md:grid-cols-[1fr_260px] gap-6">
    <div className="min-w-0">
      <div className="flex items-start gap-3">
        <div className="mt-1.5"><Check3 checked={t.completed} priority={t.priority} onChange={() => completeWithToast(t)} label={t.completed ? 'Reopen task' : 'Complete task'} size={20} /></div>
        <div className="flex-1 min-w-0">
          <textarea className={cx('w-full bg-transparent text-xl font-semibold text-ink-50 outline-none resize-none leading-snug', t.completed && 'line-through text-ink-500')} rows={1} value={title} onChange={e => setTitle(e.target.value.replace(/\n/g, ''))} onBlur={saveTitle} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur() } }} aria-label="Title" style={{ height: 'auto' }} />
          <textarea className="w-full bg-transparent text-sm text-ink-300 outline-none resize-y min-h-[60px] placeholder:text-ink-600 mt-1" placeholder="Add a description…" value={desc} onChange={e => setDesc(e.target.value)} onBlur={saveDesc} aria-label="Description" />
        </div>
      </div>
      {t.noteId && notes.find(n => n.id === t.noteId) && <button className="chip !h-7 !px-2.5 mt-2" onClick={() => { openTask(null); nav('/notes?open=' + t.noteId) }}><FileText size={12} />From note: {notes.find(n => n.id === t.noteId)!.title || 'Untitled'}</button>}

      {/* Subtasks */}
      <section className="mt-6">
        <div className="flex items-center justify-between mb-2"><h3 className="label !mb-0">Subtasks {subs.length > 0 && `· ${subs.filter(s => s.completed).length}/${subs.length}`}</h3></div>
        <div className="space-y-0.5" data-testid="subtasks">{subs.map((s, i) => <div key={s.id} className="group flex items-center gap-2.5 py-1.5 px-1 rounded-lg hover:bg-ink-800/50">
          <Check3 checked={s.completed} priority={s.priority} onChange={() => completeWithToast(s)} label={`Complete ${s.title}`} size={16} />
          <input className={cx('flex-1 min-w-0 bg-transparent text-sm outline-none', s.completed && 'line-through text-ink-500')} defaultValue={s.title} key={s.title} onBlur={e => { const v = e.target.value.trim(); if (v && v !== s.title) updateTask(s.id, { title: v }); else e.target.value = s.title }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} aria-label="Subtask title" />
          {s.dueDate && <span className="text-[11px] text-ink-500">{relativeDay(s.dueDate, today, prefs.dateFormat)}</span>}
          {all.some(x => x.parentId === s.id) && <span className="text-[11px] text-ink-500">{all.filter(x => x.parentId === s.id).length} sub</span>}
          <div className="flex md:opacity-0 group-hover:opacity-100">
            <button className="btn-icon !h-7 !w-7" disabled={i === 0} onClick={() => nudgeTask(s.id, -1)} aria-label="Move subtask up"><ArrowUp size={13} /></button>
            <button className="btn-icon !h-7 !w-7" disabled={i === subs.length - 1} onClick={() => nudgeTask(s.id, 1)} aria-label="Move subtask down"><ArrowDown size={13} /></button>
            <button className="btn-icon !h-7 !w-7" onClick={() => openTask(s.id)} aria-label="Open subtask"><ChevronRight size={13} /></button>
            <button className="btn-icon !h-7 !w-7 hover:!text-red-400" onClick={() => confirmDeleteTask(s)} aria-label="Delete subtask"><Trash2 size={13} /></button>
          </div>
        </div>)}</div>
        <form className="flex gap-2 mt-2" onSubmit={e => { e.preventDefault(); addSub() }}><input className="input" placeholder="Add subtask (natural language works)" value={newSub} onChange={e => setNewSub(e.target.value)} data-testid="subtask-input" /><button className="btn-outline" disabled={!newSub.trim()} aria-label="Add subtask"><Plus size={15} /></button></form>
      </section>

      {/* Comments / notes */}
      <section className="mt-6">
        <h3 className="label flex items-center gap-1.5"><MessageSquare size={12} />Comments & notes</h3>
        <div className="space-y-2">{t.comments.map(c => <div key={c.id} className="group rounded-lg bg-ink-800/50 px-3 py-2 text-sm">
          <div className="flex justify-between text-[11px] text-ink-500 mb-0.5"><span>{new Date(c.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span><button className="opacity-0 group-hover:opacity-100 hover:text-red-400" onClick={() => up({ comments: t.comments.filter(x => x.id !== c.id) }, 'Comment deleted')} aria-label="Delete comment"><X size={12} /></button></div>
          <div className="text-ink-200 whitespace-pre-wrap">{c.text}</div></div>)}</div>
        <form className="flex gap-2 mt-2" onSubmit={e => { e.preventDefault(); if (comment.trim()) { up({ comments: [...t.comments, { id: uid(), text: comment.trim(), at: nowISO() }] }, 'Comment added'); setComment('') } }}>
          <input className="input" placeholder="Write a comment…" value={comment} onChange={e => setComment(e.target.value)} /><button className="btn-outline" disabled={!comment.trim()}>Post</button></form>
      </section>

      {/* Links (attachments) */}
      <section className="mt-6">
        <h3 className="label flex items-center gap-1.5"><Link2 size={12} />Links</h3>
        <div className="space-y-1">{t.links.map(l => <div key={l.id} className="flex items-center gap-2 text-sm group"><a className="text-ink-200 underline underline-offset-2 truncate" href={safeHref(l.url)} target="_blank" rel="noopener noreferrer">{l.name}</a><button className="opacity-0 group-hover:opacity-100 text-ink-500 hover:text-red-400" onClick={() => up({ links: t.links.filter(x => x.id !== l.id) })} aria-label="Remove link"><X size={12} /></button></div>)}</div>
        <form className="flex gap-2 mt-2" onSubmit={e => { e.preventDefault(); try { const u = new URL(link.trim()); if (!/^https?:$/.test(u.protocol)) throw 0; up({ links: [...t.links, { id: uid(), url: u.href, name: u.hostname + (u.pathname.length > 1 ? u.pathname : '') }] }, 'Link added'); setLink('') } catch { toast('Enter a full web address starting with https://', { kind: 'err' }) } }}>
          <input className="input" placeholder="https://… (documents, files in your own cloud drive)" value={link} onChange={e => setLink(e.target.value)} /><button className="btn-outline" disabled={!link.trim()}>Attach</button></form>
        <p className="text-[11px] text-ink-500 mt-1">File uploads aren’t stored by DAYFLOW (to stay within free storage). Attach a link to a file in your own drive instead.</p>
      </section>

      {history.length > 0 && <section className="mt-6"><h3 className="label flex items-center gap-1.5"><History size={12} />Completion history ({history.length})</h3>
        <div className="flex flex-wrap gap-1.5">{history.slice(0, 30).map(h => <span key={h.id} className="chip">{formatDate(h.date, prefs.dateFormat)}</span>)}</div></section>}
      <div className="text-[11px] text-ink-500 mt-6">Created {new Date(t.createdAt).toLocaleString()} · Updated {new Date(t.updatedAt).toLocaleString()}</div>
    </div>

    {/* Side panel */}
    <aside className="space-y-4 md:border-l md:border-ink-800 md:pl-5">
      <SideField icon={<Hash size={13} />} label="Project">
        <select className="input" value={t.projectId ?? ''} onChange={e => up({ projectId: e.target.value || null }, 'Task moved')} aria-label="Project"><option value="">Inbox</option>{projects.filter(p => p.status !== 'archived' || p.id === t.projectId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        {secs.length > 0 && !t.parentId && <select className="input mt-2" value={t.sectionId ?? ''} onChange={e => up({ sectionId: e.target.value || null })} aria-label="Section"><option value="">No section</option>{secs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
      </SideField>
      <SideField icon={<Calendar size={13} />} label="Due date">
        <div className="flex gap-2"><input type="date" className="input" value={t.dueDate ?? ''} onChange={e => up({ dueDate: e.target.value || null, ...(e.target.value ? {} : { dueTime: null }) }, 'Task rescheduled')} aria-label="Due date" data-testid="due-date" />
          {t.dueDate && <button className="btn-icon" onClick={() => up({ dueDate: null, dueTime: null, recurrence: null }, 'Date removed')} aria-label="Clear date"><X size={14} /></button>}</div>
      </SideField>
      <SideField icon={<Clock size={13} />} label="Time & duration">
        <div className="flex gap-2"><input type="time" className="input" value={t.dueTime ?? ''} disabled={!t.dueDate} onChange={e => up({ dueTime: e.target.value || null })} aria-label="Due time" />
          <div className="relative w-28"><Timer size={12} className="absolute left-2.5 top-3 text-ink-500" /><input type="number" min={5} step={5} className="input !pl-7" placeholder="min" value={t.durationMin ?? ''} onChange={e => up({ durationMin: e.target.value ? Math.max(1, Number(e.target.value)) : null })} aria-label="Duration in minutes" /></div></div>
      </SideField>
      <SideField icon={<Repeat size={13} />} label="Repeat">
        <button className="input text-left truncate" onClick={() => setShowRec(v => !v)} data-testid="repeat-btn">{describeRecurrence(t.recurrence)}</button>
        {showRec && <div className="mt-2"><RecurrenceEditor value={t.recurrence} onChange={r => up({ recurrence: r, reminders: r ? t.reminders.filter(x => !x.at) : t.reminders }, r ? 'Repeat set' : 'Repeat removed')} /></div>}
        {t.recurrence && t.completedCount > 0 && <div className="text-[11px] text-ink-500 mt-1">Completed {t.completedCount}× so far</div>}
      </SideField>
      <SideField icon={<Flag size={13} />} label="Priority">
        <div className="grid grid-cols-4 gap-1">{([1, 2, 3, 4] as Priority[]).map(p => <button key={p} title={PRIORITY_LABEL[p]} aria-label={PRIORITY_LABEL[p]} aria-pressed={t.priority === p} onClick={() => up({ priority: p })} className={cx('h-8 rounded-lg border text-xs flex items-center justify-center gap-1', t.priority === p ? 'border-ink-400 bg-ink-800' : 'border-ink-700')}><Flag size={12} style={{ color: PRIORITY_COLOR[p] }} fill={p < 4 ? PRIORITY_COLOR[p] : 'none'} />P{p}</button>)}</div>
      </SideField>
      <SideField icon={<Tag size={13} />} label="Labels">
        <div className="flex flex-wrap gap-1.5 mb-2">{t.labelIds.map(id => { const l = labels.find(x => x.id === id); return l && <span key={id} className="chip !h-6" style={{ color: l.color }}>@{l.name}<button onClick={() => up({ labelIds: t.labelIds.filter(x => x !== id) })} aria-label={`Remove label ${l.name}`}><X size={11} /></button></span> })}</div>
        <div className="relative"><input className="input" placeholder="Add label…" value={labelQ} onChange={e => setLabelQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && labelQ.trim()) { e.preventDefault(); const ex = labels.find(l => l.name.toLowerCase() === labelQ.trim().replace(/^@/, '').toLowerCase()); const id = ex ? ex.id : createLabel(labelQ).id; if (!t.labelIds.includes(id)) up({ labelIds: [...t.labelIds, id] }); setLabelQ('') } }} aria-label="Add label" />
          {labelQ && <div className="absolute z-10 mt-1 w-full rounded-lg border border-ink-700 bg-ink-900 p-1 shadow-xl max-h-40 overflow-y-auto">{labels.filter(l => !t.labelIds.includes(l.id) && l.name.toLowerCase().includes(labelQ.replace(/^@/, '').toLowerCase())).map(l => <button key={l.id} className="w-full text-left px-2 py-1.5 text-sm rounded hover:bg-ink-800" onClick={() => { up({ labelIds: [...t.labelIds, l.id] }); setLabelQ('') }}>@{l.name}</button>)}<div className="px-2 py-1 text-[11px] text-ink-500">Enter to create “{labelQ.replace(/^@/, '')}”</div></div>}
        </div>
        {!labelQ && labels.filter(l => !t.labelIds.includes(l.id)).length > 0 && <div className="flex flex-wrap gap-1 mt-2">{labels.filter(l => !t.labelIds.includes(l.id)).slice(0, 8).map(l => <button key={l.id} className="chip hover:border-ink-500" onClick={() => up({ labelIds: [...t.labelIds, l.id] })}>+ {l.name}</button>)}</div>}
      </SideField>
      <SideField icon={<Bell size={13} />} label="Reminders">
        <div className="space-y-1 mb-2">{t.reminders.map(r => <div key={r.id} className="flex items-center justify-between text-sm text-ink-200 bg-ink-800/50 rounded-lg px-2.5 py-1.5"><span>{reminderText(r)}</span><button className="text-ink-500 hover:text-red-400" onClick={() => up({ reminders: t.reminders.filter(x => x.id !== r.id) }, 'Reminder removed')} aria-label="Remove reminder"><X size={12} /></button></div>)}</div>
        <select className="input" value="" disabled={!t.dueDate} onChange={e => { if (e.target.value !== '') addReminder({ minutesBefore: Number(e.target.value) }) }} aria-label="Add reminder relative to due time">
          <option value="">{t.dueDate ? 'Add reminder before due…' : 'Set a due date first'}</option>{REL_OPTIONS.map(o => <option key={o.m} value={o.m}>{o.l}</option>)}</select>
        {!t.dueTime && t.dueDate && <div className="text-[11px] text-ink-500 mt-1">No time set — relative reminders use 9:00 AM.</div>}
        {!t.recurrence && <div className="flex gap-2 mt-2"><input type="datetime-local" className="input text-xs" value={absAt} onChange={e => setAbsAt(e.target.value)} aria-label="Custom reminder date and time" /><button className="btn-outline !px-2.5" disabled={!absAt} onClick={() => { addReminder({ at: new Date(absAt).toISOString() }); setAbsAt('') }}>Add</button></div>}
      </SideField>
      <div className="pt-3 border-t border-ink-800 grid grid-cols-3 gap-2">
        <button className="btn-ghost !px-2 text-xs flex-col !h-auto py-2" onClick={() => { const c = duplicateTask(t.id); toast('Duplicated', { undo: true }); openTask(c.id) }}><Copy size={15} />Duplicate</button>
        <button className="btn-ghost !px-2 text-xs flex-col !h-auto py-2" onClick={() => { archiveTask(t.id, !t.archived); toast(t.archived ? 'Restored' : 'Archived', { undo: true }); if (!t.archived) openTask(null) }}><Archive size={15} />{t.archived ? 'Unarchive' : 'Archive'}</button>
        <button className="btn-ghost !px-2 text-xs flex-col !h-auto py-2 hover:!text-red-400" onClick={() => confirmDeleteTask(t)}><Trash2 size={15} />Delete</button>
      </div>
      {t.dueDate && <div className="text-xs text-ink-500">Due {formatDate(t.dueDate, prefs.dateFormat)}{t.dueTime && ' at ' + formatTime(t.dueTime)}</div>}
      <TaskHistory id={t.id} />
    </aside>
  </div>
}
function SideField({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return <div><div className="label flex items-center gap-1.5">{icon}{label}</div>{children}</div>
}

/** The last few changes to this task, from the account's activity history. */
function TaskHistory({ id }: { id: string }) {
  const activity = useData('activity')
  const mine = activity.filter(a => a.items.some(i => i.id === id)).sort((x, y) => y.at.localeCompare(x.at)).slice(0, 5)
  if (!mine.length) return null
  return <div className="pt-3 border-t border-ink-800" data-testid="task-history"><div className="label">History</div>
    <ul className="space-y-1.5">{mine.map(a => { const f = a.items.find(i => i.id === id)?.fields
      return <li key={a.id} className="text-xs text-ink-400"><span className="text-ink-200">{a.action}</span>{f?.length ? ` — ${f.join(', ')}` : ''}<div className="text-[11px] text-ink-500">{new Date(a.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · {a.device}</div></li> })}</ul>
    <Link to="/activity" className="text-[11px] text-ink-500 hover:text-ink-200 mt-1.5 inline-block" onClick={() => openTask(null)}>All activity →</Link>
  </div>
}
