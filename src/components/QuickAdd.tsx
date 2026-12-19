import { useMemo, useState, useRef, useEffect } from 'react'
import { Calendar, Flag, Hash, Repeat, Clock, Tag, AlertCircle, Timer } from 'lucide-react'
import { Task, Priority } from '../lib/types'
import { parseQuickAdd, ParseResult } from '../lib/nlp'
import { useData, usePrefs } from '../lib/store'
import { commitQuickAdd } from '../lib/actions'
import { useToday } from '../lib/selectors'
import { nowTimeIn, relativeDay, formatTime } from '../lib/dates'
import { describeRecurrence } from '../lib/recur'
import { closeQuickAdd, useUI } from '../lib/ui'
import { Modal, Field, toast, PRIORITY_COLOR } from './ui'
import { RecurrenceEditor } from './RecurrenceEditor'

export function QuickAddForm({ defaults = {}, onDone, autoFocus = true, compact }: { defaults?: Partial<Task>; onDone?: (t: Task | null) => void; autoFocus?: boolean; compact?: boolean }) {
  const projects = useData('projects'), labels = useData('labels'), sections = useData('sections')
  const prefs = usePrefs(); const today = useToday()
  const [text, setText] = useState('')
  const [desc, setDesc] = useState('')
  const [projectId, setProjectId] = useState<string | null>(defaults.projectId ?? null)
  const [review, setReview] = useState<ParseResult | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (autoFocus) inputRef.current?.focus() }, [autoFocus])
  const parsed = useMemo(() => text.trim() ? parseQuickAdd(text, { today, nowTime: nowTimeIn(prefs.timezone), projects, labels }) : null, [text, today, projects, labels, prefs.timezone])

  function submit(r: ParseResult | null) {
    if (!r || !r.title.trim()) { inputRef.current?.focus(); return }
    const extra: Partial<Task> = { ...defaults, description: desc.trim() }
    if (!r.projectId && !r.projectName) { extra.projectId = projectId; if (projectId !== (defaults.projectId ?? null)) extra.sectionId = null }
    const t = commitQuickAdd(r, extra)
    if (t) toast(`Added “${t.title}”${t.dueDate ? ' · ' + relativeDay(t.dueDate, today, prefs.dateFormat) : ''}`, { undo: true })
    setText(''); setDesc(''); setReview(null); onDone?.(t); inputRef.current?.focus()
  }
  function onEnter() {
    if (!parsed) return
    if (parsed.uncertain.length && !review) { setReview({ ...parsed }); return }
    submit(review ?? parsed)
  }
  const sectionName = defaults.sectionId ? sections.find(s => s.id === defaults.sectionId)?.name : null

  if (review) return <ReviewPanel r={review} setR={setReview} projects={projects} onCancel={() => setReview(null)} onConfirm={() => submit(review)} />

  return <div className={compact ? '' : 'space-y-3'}>
    <div className="rounded-xl border border-ink-700 bg-ink-950/60 focus-within:border-ink-400 transition-colors">
      <input ref={inputRef} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter() } }}
        placeholder={compact ? 'Task name — try “Call Sam tomorrow 3pm p2”' : 'e.g. Study mathematics every Monday at 6 PM #School p2 @focus'}
        className="w-full bg-transparent px-3.5 pt-3 pb-1 text-[15px] text-ink-50 placeholder:text-ink-500 outline-none" aria-label="Task name with natural language" data-testid="quick-input" />
      {!compact && <input value={desc} onChange={e => setDesc(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter() } }} placeholder="Description" className="w-full bg-transparent px-3.5 pb-2 text-sm text-ink-300 placeholder:text-ink-600 outline-none" aria-label="Description" />}
      <ParsedChips p={parsed} today={today} />
    </div>
    <div className="flex items-center justify-between gap-2 flex-wrap mt-2">
      <div className="flex items-center gap-2 text-xs text-ink-500">
        <select className="input !h-8 !w-auto text-xs" value={parsed?.projectId ?? (parsed?.projectName ? '__new' : projectId ?? '')} disabled={!!parsed?.projectName} onChange={e => setProjectId(e.target.value || null)} aria-label="Project">
          <option value="">Inbox</option>{projects.filter(p => p.status !== 'archived').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          {parsed?.projectName && !parsed.projectId && <option value="__new">{parsed.projectName} (new)</option>}
        </select>
        {sectionName && <span className="chip">/ {sectionName}</span>}
        {!compact && <span className="hidden sm:inline">Use <span className="kbd">#</span> project <span className="kbd">@</span> label <span className="kbd">p1</span> priority</span>}
      </div>
      <div className="flex gap-2">
        {onDone && <button className="btn-ghost !h-8" onClick={() => onDone(null)}>Cancel</button>}
        <button className="btn-primary !h-8" disabled={!parsed?.title} onClick={onEnter} data-testid="quick-submit">{parsed?.uncertain.length ? 'Review' : 'Add task'}</button>
      </div>
    </div>
  </div>
}

function ParsedChips({ p, today }: { p: ParseResult | null; today: string }) {
  const prefs = usePrefs()
  if (!p || (!p.tokens.length && !p.uncertain.length)) return null
  return <div className="flex flex-wrap gap-1.5 px-3 pb-2.5" aria-live="polite" data-testid="parse-chips">
    {p.dueDate && <span className="chip !border-accent/40 !text-accent"><Calendar size={11} />{relativeDay(p.dueDate, today, prefs.dateFormat)}</span>}
    {p.dueTime && <span className="chip"><Clock size={11} />{formatTime(p.dueTime)}</span>}
    {p.recurrence && <span className="chip"><Repeat size={11} />{describeRecurrence(p.recurrence)}</span>}
    {p.priority && p.priority < 4 && <span className="chip" style={{ color: PRIORITY_COLOR[p.priority], borderColor: PRIORITY_COLOR[p.priority] + '66' }}><Flag size={11} />P{p.priority}</span>}
    {p.projectName && <span className="chip"><Hash size={11} />{p.projectName}{!p.projectId && ' (new)'}</span>}
    {p.labelNames.map(l => <span key={l} className="chip"><Tag size={11} />{l}{p.newLabels.includes(l) && ' (new)'}</span>)}
    {p.durationMin && <span className="chip"><Timer size={11} />{p.durationMin} min</span>}
    {p.uncertain.length > 0 && <span className="chip !border-amber-500/40 !text-amber-400"><AlertCircle size={11} />Needs review</span>}
  </div>
}

function ReviewPanel({ r, setR, projects, onCancel, onConfirm }: { r: ParseResult; setR: (r: ParseResult) => void; projects: { id: string; name: string }[]; onCancel: () => void; onConfirm: () => void }) {
  const [editRec, setEditRec] = useState(false)
  return <div className="space-y-4" data-testid="review-panel">
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-200/90 space-y-1">
      <div className="font-medium flex items-center gap-2"><AlertCircle size={15} />Please check how this was understood</div>
      {r.uncertain.map((u, i) => <div key={i} className="text-amber-200/70">• {u}</div>)}
    </div>
    <Field label="Title"><input className="input" value={r.title} onChange={e => setR({ ...r, title: e.target.value })} /></Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Date"><input type="date" className="input" value={r.dueDate ?? ''} onChange={e => setR({ ...r, dueDate: e.target.value || null })} /></Field>
      <Field label="Time"><input type="time" className="input" value={r.dueTime ?? ''} onChange={e => setR({ ...r, dueTime: e.target.value || null })} /></Field>
      <Field label="Priority"><select className="input" value={r.priority ?? 4} onChange={e => setR({ ...r, priority: Number(e.target.value) as Priority })}>{[1, 2, 3, 4].map(p => <option key={p} value={p}>P{p}{p === 4 ? ' (none)' : ''}</option>)}</select></Field>
      <Field label="Project"><select className="input" value={r.projectId ?? (r.projectName ? '__new' : '')} onChange={e => { const v = e.target.value; if (v === '__new') return; const p = projects.find(p => p.id === v); setR({ ...r, projectId: p?.id ?? null, projectName: p?.name ?? null, uncertain: r.uncertain }) }}>
        <option value="">Inbox</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}{r.projectName && !r.projectId && <option value="__new">Create “{r.projectName}”</option>}
      </select></Field>
    </div>
    <div className="flex items-center justify-between text-sm"><span className="text-ink-400 flex items-center gap-2"><Repeat size={14} />{describeRecurrence(r.recurrence)}</span><button className="btn-ghost !h-7 text-xs" onClick={() => setEditRec(v => !v)}>{editRec ? 'Done' : 'Change'}</button></div>
    {editRec && <RecurrenceEditor value={r.recurrence} onChange={rec => setR({ ...r, recurrence: rec })} />}
    <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={onCancel}>Back</button><button className="btn-primary" onClick={onConfirm} disabled={!r.title.trim()} data-testid="review-confirm">Confirm & add</button></div>
  </div>
}

export function QuickAddModal() {
  const ui = useUI()
  return <Modal open={!!ui.quickAdd} onClose={closeQuickAdd} title="Quick add" wide label="Quick add task">
    {ui.quickAdd && <QuickAddForm defaults={ui.quickAdd} />}
  </Modal>
}
