import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileUp, ShieldCheck, ChevronDown, ChevronRight, AlertTriangle, Check, FileText, Undo2, RotateCcw } from 'lucide-react'
import { useData, usePrefs, undo } from '../lib/store'
import { useToday } from '../lib/selectors'
import { relativeDay } from '../lib/dates'
import type { ImportItem, ImportResult, Kind } from '../lib/importDoc'
import { commitImport } from '../lib/importCommit'
import { cx } from '../lib/util'
import { PageHeader, Spinner, toast, PRIORITY_COLOR } from '../components/ui'
import type { Priority } from '../lib/types'

type Row = ImportItem & { on: boolean }
const KIND_LABEL: Record<Kind, string> = { lesson: 'Lessons', homework: 'Homework', project: 'Projects', deadline: 'Deadlines', task: 'Tasks' }
const ONE: Record<Kind, string> = { lesson: 'Lesson', homework: 'Homework', project: 'Project', deadline: 'Deadline', task: 'Task' }
const ACCEPT = '.pdf,.xlsx,.csv,.tsv,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain'

export function ImportPage() {
  const prefs = usePrefs(); const today = useToday()
  const projects = useData('projects')
  const input = useRef<HTMLInputElement>(null)
  const [phase, setPhase] = useState<'pick' | 'reading' | 'review' | 'done'>('pick')
  const [error, setError] = useState<string | null>(null)
  const [file, setFile] = useState('')
  const [res, setRes] = useState<(ImportResult & { source: string }) | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [sections, setSections] = useState(true)
  const [keepRest, setKeepRest] = useState(true)
  const [done, setDone] = useState<{ tasks: number; projects: string[]; noteId: string | null } | null>(null)

  async function pick(f: File | undefined) {
    if (!f) return
    setError(null); setFile(f.name); setPhase('reading')
    try {
      const { readAndOrganize } = await import('../lib/readDoc')
      const r = await readAndOrganize(f, { today, dateFormat: prefs.dateFormat, fileName: f.name })
      if (!r.items.length) { setError(r.leftover.trim() ? 'DAYFLOW read the file but found no tasks, dates or lists in it.' : 'No text was found in this file.'); setPhase('pick'); return }
      setRes(r); setRows(r.items.map(i => ({ ...i, on: true })))
      const groups = [...new Set(r.items.map(i => i.group))]
      setNames(Object.fromEntries(groups.map(g => [g, g])))
      setOpen(Object.fromEntries(groups.map(g => [g, groups.length <= 4])))
      setKeepRest(!!r.leftover.trim()); setPhase('review')
    } catch (e) {
      setError(e instanceof Error && e.name === 'ReadError' ? e.message : 'Something went wrong while reading this file. Please try another file.')
      setPhase('pick')
    } finally { if (input.current) input.current.value = '' }
  }

  const groups = useMemo(() => { const m = new Map<string, Row[]>(); rows.forEach(r => m.set(r.group, [...(m.get(r.group) ?? []), r])); return [...m.entries()] }, [rows])
  const kinds = useMemo(() => [...new Set(rows.map(r => r.kind))], [rows])
  const chosen = rows.filter(r => r.on)
  const set = (key: string, p: Partial<Row>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...p } : r)))
  const setMany = (pred: (r: Row) => boolean, on: boolean) => setRows(rs => rs.map(r => (pred(r) ? { ...r, on } : r)))
  const existing = (g: string) => projects.some(p => p.status !== 'archived' && p.name.trim().toLowerCase() === (names[g] ?? g).trim().toLowerCase())

  function add() {
    if (!chosen.length) return
    // A subtask whose parent is not chosen becomes a normal task.
    const keys = new Set(chosen.map(r => r.key))
    const items = chosen.map(r => ({ ...r, parentKey: r.parentKey && keys.has(r.parentKey) ? r.parentKey : null }))
    const out = commitImport(items, { names, sections, note: keepRest && res?.leftover.trim() ? { title: `Imported from ${file}`, text: res.leftover } : null })
    setDone(out); setPhase('done')
    toast(`Added ${out.tasks} task${out.tasks === 1 ? '' : 's'}`)
  }
  function reset() { setPhase('pick'); setRes(null); setRows([]); setDone(null); setError(null) }

  return <div className="pb-28">
    <PageHeader icon={<FileUp size={24} className="text-ink-400" />} title="Import a file" subtitle="Turn a PDF, Excel sheet or list into organized tasks." />

    {phase === 'pick' && <div className="space-y-4 max-w-xl">
      <button type="button" onClick={() => input.current?.click()} className="w-full card !rounded-2xl border-dashed !border-ink-700 px-6 py-10 text-center hover:!border-ink-500 transition-colors" data-testid="import-pick">
        <FileUp size={28} className="mx-auto text-ink-300" />
        <div className="mt-3 text-ink-50 font-medium">Choose a file</div>
        <div className="mt-1 text-xs text-ink-500">PDF, Excel (.xlsx), CSV or text</div>
      </button>
      <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={e => pick(e.target.files?.[0])} data-testid="import-input" />
      {error && <div className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-200" role="alert" data-testid="import-error"><AlertTriangle size={16} className="shrink-0 mt-0.5" /><span>{error}</span></div>}
      <div className="flex gap-2.5 rounded-xl border border-ink-800 p-3.5 text-xs text-ink-400 leading-relaxed"><ShieldCheck size={16} className="shrink-0 mt-0.5 text-ink-300" />
        <span>The file is read <b className="text-ink-200">on this device</b>. It is never uploaded, and no AI is used. You check everything before it’s added.</span></div>
      <div className="text-xs text-ink-500 leading-relaxed space-y-1.5">
        <div className="text-ink-300 font-medium">What DAYFLOW understands</div>
        <div>• <b className="text-ink-300">Weekly planners</b> with subjects, lessons, homework and due dates: each subject becomes a project.</div>
        <div>• <b className="text-ink-300">Lists</b> with headings and bullet points: headings become projects, indented points become subtasks.</div>
        <div>• <b className="text-ink-300">Tables</b> with columns like Task, Due date, Priority, Project.</div>
        <div>• Dates like 22/12/2026, Dec 22, next Monday, tomorrow.</div>
        <div className="pt-1">Scanned PDFs (photos of paper) have no text to read, so they can’t be imported.</div>
      </div>
    </div>}

    {phase === 'reading' && <div className="flex items-center gap-3 text-sm text-ink-300 py-10" data-testid="import-reading"><Spinner />Reading {file}…</div>}

    {phase === 'review' && res && <div className="space-y-4">
      <div className="card px-4 py-3.5">
        <div className="text-ink-50 font-medium" data-testid="import-summary">Found {rows.length} item{rows.length === 1 ? '' : 's'} in {groups.length} group{groups.length === 1 ? '' : 's'}</div>
        <div className="text-xs text-ink-500 mt-0.5 truncate">{file} · {res.method === 'planner' ? 'read as a weekly planner' : res.method === 'table' ? 'read as a table' : 'read as a list'}</div>
        {res.notices.map((n, i) => <div key={i} className="text-xs text-ink-400 mt-1.5">{n}</div>)}
        <div className="flex flex-wrap gap-1.5 mt-3" aria-label="Choose what to add">
          {kinds.map(k => { const all = rows.filter(r => r.kind === k), on = all.filter(r => r.on).length; return <button key={k} type="button" onClick={() => setMany(r => r.kind === k, on < all.length)} className={cx('h-7 px-2.5 rounded-full border text-xs transition-colors', on ? 'border-ink-400 text-ink-50 bg-ink-800' : 'border-ink-700 text-ink-500')} aria-pressed={on > 0}>{on === all.length ? <Check size={12} className="inline -mt-0.5 mr-1" /> : null}{KIND_LABEL[k]} {on}/{all.length}</button> })}
        </div>
      </div>

      {groups.map(([g, items]) => { const on = items.filter(i => i.on).length; const isOpen = open[g]; return <section key={g} className="card !rounded-xl overflow-hidden" data-testid="import-group">
        <div className="flex items-center gap-2.5 px-3.5 py-2.5">
          <input type="checkbox" aria-label={`Include ${names[g] ?? g}`} checked={on === items.length} ref={el => { if (el) el.indeterminate = on > 0 && on < items.length }} onChange={() => setMany(r => r.group === g, on < items.length)} className="h-4 w-4 accent-white" />
          <input className="flex-1 min-w-0 bg-transparent text-sm font-medium text-ink-50 outline-none border-b border-transparent focus:border-ink-600" value={names[g] ?? g} onChange={e => setNames(n => ({ ...n, [g]: e.target.value }))} aria-label="Project name" />
          <span className="text-[11px] text-ink-500 whitespace-nowrap">{on}/{items.length}</span>
          <button type="button" className="h-8 w-8 grid place-items-center rounded-lg hover:bg-ink-800 text-ink-400" onClick={() => setOpen(o => ({ ...o, [g]: !o[g] }))} aria-label={isOpen ? 'Collapse' : 'Expand'} aria-expanded={isOpen}>{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
        </div>
        <div className="px-3.5 -mt-1.5 pb-2 text-[11px] text-ink-500">{existing(g) ? 'Adds to your existing project' : 'New project'}{!isOpen && ` · ${[...new Set(items.map(i => KIND_LABEL[i.kind].toLowerCase()))].join(', ')}`}</div>
        {isOpen && <ul className="border-t border-ink-800/70 divide-y divide-ink-800/60">
          {items.map(r => <li key={r.key} className={cx('px-3.5 py-2.5 flex gap-2.5', !r.on && 'opacity-45', r.parentKey && 'pl-9')}>
            <input type="checkbox" checked={r.on} onChange={() => set(r.key, { on: !r.on })} className="h-4 w-4 mt-1.5 accent-white shrink-0" aria-label={`Include ${r.title}`} />
            <div className="flex-1 min-w-0">
              <textarea rows={1} value={r.title} onChange={e => set(r.key, { title: e.target.value })} className="w-full resize-none bg-transparent text-sm text-ink-100 outline-none leading-snug [field-sizing:content] border-b border-transparent focus:border-ink-600" aria-label="Task title" dir="auto" />
              {r.notes && <div className="text-[11px] text-ink-500 line-clamp-2 mt-0.5 flex gap-1" dir="auto"><FileText size={11} className="shrink-0 mt-[2px]" />{r.notes.split('\n')[0]}</div>}
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <span className="chip">{ONE[r.kind]}</span>
                <label className="relative">
                  <span className="sr-only">Due date</span>
                  <input type="date" value={r.dueDate ?? ''} onChange={e => set(r.key, { dueDate: e.target.value || null })} className={cx('h-6 rounded-md border px-1.5 text-[11px] bg-transparent', r.dueDate ? 'border-ink-600 text-ink-200' : 'border-ink-800 text-ink-500')} />
                </label>
                {r.dueDate && <span className="text-[11px] text-ink-400">{relativeDay(r.dueDate, today, prefs.dateFormat)}</span>}
                <select value={r.priority} onChange={e => set(r.key, { priority: Number(e.target.value) as Priority })} className="h-6 rounded-md border border-ink-800 bg-transparent px-1 text-[11px]" style={{ color: PRIORITY_COLOR[r.priority] }} aria-label="Priority">
                  {[1, 2, 3, 4].map(p => <option key={p} value={p}>P{p}</option>)}
                </select>
              </div>
            </div>
          </li>)}
        </ul>}
      </section> })}

      <div className="card px-4 py-3 space-y-2.5 text-sm">
        <label className="flex items-start gap-2.5"><input type="checkbox" className="h-4 w-4 mt-0.5 accent-white" checked={sections} onChange={() => setSections(s => !s)} /><span><span className="text-ink-100">Sort into sections</span><span className="block text-xs text-ink-500">Lessons, Homework, Projects and Deadlines inside each project.</span></span></label>
        {!!res.leftover.trim() && <label className="flex items-start gap-2.5"><input type="checkbox" className="h-4 w-4 mt-0.5 accent-white" checked={keepRest} onChange={() => setKeepRest(s => !s)} /><span><span className="text-ink-100">Save the rest of the text as a note</span><span className="block text-xs text-ink-500">Titles, reminders and notes from the file that aren’t tasks, so nothing is lost.</span></span></label>}
      </div>

      <div className="fixed inset-x-0 z-30 bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0 border-t border-ink-800 bg-ink-950/95 backdrop-blur px-4 py-3 md:pb-[max(12px,env(safe-area-inset-bottom))] md:pl-[284px]">
        <div className="max-w-3xl mx-auto flex items-center gap-2">
          <button type="button" className="btn-outline !h-10" onClick={reset}>Cancel</button>
          <button type="button" className="btn-primary !h-10 flex-1" disabled={!chosen.length} onClick={add} data-testid="import-add">Add {chosen.length} task{chosen.length === 1 ? '' : 's'}</button>
        </div>
      </div>
    </div>}

    {phase === 'done' && done && <div className="max-w-xl space-y-4" data-testid="import-done">
      <div className="card px-5 py-5">
        <div className="flex items-center gap-2 text-ink-50 font-medium"><Check size={18} />Added {done.tasks} task{done.tasks === 1 ? '' : 's'}{done.projects.length ? ` to ${done.projects.length} project${done.projects.length === 1 ? '' : 's'}` : ''}</div>
        {done.noteId && <div className="text-xs text-ink-500 mt-1">The rest of the text was saved as a note.</div>}
        <div className="flex flex-wrap gap-2 mt-4">
          {done.projects.slice(0, 12).map(id => { const p = projects.find(x => x.id === id); return p ? <Link key={id} to={`/project/${id}`} className="chip !h-7 !px-2.5 hover:border-ink-500"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</Link> : null })}
          {done.noteId && <Link to="/notes" className="chip !h-7 !px-2.5 hover:border-ink-500"><FileText size={12} />Notes</Link>}
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-outline" onClick={() => { const l = undo(); if (l) { toast('Import undone'); reset() } }}><Undo2 size={14} />Undo import</button>
        <button type="button" className="btn-outline" onClick={reset}><RotateCcw size={14} />Import another file</button>
      </div>
    </div>}
  </div>
}
