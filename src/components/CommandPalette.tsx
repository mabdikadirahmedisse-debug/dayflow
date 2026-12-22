import { useEffect, useMemo, useState, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Plus, CheckSquare, Hash, NotebookPen, Target, Repeat2, CalendarDays, ArrowRight, Moon, CornerDownLeft } from 'lucide-react'
import { useUI, setPalette, openQuickAdd, openTask, openEvent } from '../lib/ui'
import { useData, usePrefs, setPrefs, undoAction } from '../lib/store'
import { htmlToText, cx } from '../lib/util'
import { saveNote } from '../lib/actions'
import { Modal, toast } from './ui'

interface Row { id: string; group: string; icon: ReactNode; title: string; sub?: string; run: () => void }
const PAGES: [string, string][] = [['Dashboard', '/'], ['Inbox', '/inbox'], ['Today', '/today'], ['Upcoming', '/upcoming'], ['Overdue', '/overdue'], ['All tasks', '/all'], ['Completed', '/completed'], ['Activity', '/activity'], ['Priorities', '/priorities'], ['Filters & Labels', '/filters'], ['Calendar', '/calendar'], ['Habits', '/habits'], ['Notes', '/notes'], ['Goals', '/goals'], ['Finance', '/finance'], ['Analytics', '/analytics'], ['Assistant', '/assistant'], ['Import a file (PDF, Excel)', '/import'], ['Search', '/search'], ['Settings', '/settings'], ['Projects', '/projects']]

export function CommandPalette() {
  const { palette } = useUI(); const nav = useNavigate()
  const tasks = useData('tasks'), projects = useData('projects'), notes = useData('notes'), goals = useData('goals'), habits = useData('habits'), events = useData('events')
  const prefs = usePrefs()
  const [q, setQ] = useState(''); const [sel, setSel] = useState(0)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || (e.target as HTMLElement).isContentEditable
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true) }
      else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'q') { e.preventDefault(); openQuickAdd({}) }
      else if (!typing && e.key === '/') { e.preventDefault(); setPalette(true) }
      else if (!typing && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !document.querySelector('[role=dialog]')) {
        e.preventDefault(); const r = undoAction(); toast(r.ok ? `Undone: ${r.label}` : r.reason, { kind: r.ok ? 'info' : 'err' })
      }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  useEffect(() => { if (palette) { setQ(''); setSel(0) } }, [palette])
  const close = () => setPalette(false)
  const go = (to: string) => () => { close(); nav(to) }
  const rows = useMemo<Row[]>(() => {
    const s = q.trim().toLowerCase()
    const actions: Row[] = [
      { id: 'a-task', group: 'Actions', icon: <Plus size={15} />, title: s && !PAGES.some(p => p[0].toLowerCase().startsWith(s)) ? `Add task “${q.trim()}”` : 'Add task', sub: 'Q', run: () => { close(); openQuickAdd({}) } },
      { id: 'a-event', group: 'Actions', icon: <CalendarDays size={15} />, title: 'New event', run: () => { close(); openEvent({}) } },
      { id: 'a-note', group: 'Actions', icon: <NotebookPen size={15} />, title: 'New note', run: () => { close(); const n = saveNote({ title: '' }); nav('/notes?open=' + n!.id) } },
      { id: 'a-theme', group: 'Actions', icon: <Moon size={15} />, title: `Switch to ${prefs.theme === 'light' ? 'dark' : 'light'} theme`, run: () => { close(); setPrefs({ theme: prefs.theme === 'light' ? 'dark' : 'light' }) } },
    ]
    const pages: Row[] = PAGES.map(([t, to]) => ({ id: 'p' + to, group: 'Go to', icon: <ArrowRight size={15} />, title: t, run: go(to) }))
    if (!s) return [...actions, ...pages.slice(0, 8)]
    const m = (x: string) => x.toLowerCase().includes(s)
    const res: Row[] = [
      ...actions.filter(a => m(a.title) || a.id === 'a-task'),
      ...pages.filter(p => m(p.title)),
      ...tasks.filter(t => !t.archived && (m(t.title) || m(t.description))).sort((a, b) => Number(a.completed) - Number(b.completed)).slice(0, 8).map(t => ({ id: t.id, group: 'Tasks', icon: <CheckSquare size={15} />, title: t.title, sub: (t.completed ? 'Completed · ' : '') + (projects.find(p => p.id === t.projectId)?.name ?? 'Inbox'), run: () => { close(); openTask(t.id) } })),
      ...projects.filter(p => m(p.name)).slice(0, 5).map(p => ({ id: p.id, group: 'Projects', icon: <Hash size={15} />, title: p.name, run: go('/project/' + p.id) })),
      ...notes.filter(n => m(n.title) || m(n.tags.join(' ')) || m(htmlToText(n.html))).slice(0, 5).map(n => ({ id: n.id, group: 'Notes', icon: <NotebookPen size={15} />, title: n.title || 'Untitled note', run: go('/notes?open=' + n.id) })),
      ...goals.filter(g => m(g.title)).slice(0, 4).map(g => ({ id: g.id, group: 'Goals', icon: <Target size={15} />, title: g.title, run: go('/goals') })),
      ...habits.filter(h => m(h.name)).slice(0, 4).map(h => ({ id: h.id, group: 'Habits', icon: <Repeat2 size={15} />, title: h.name, run: go('/habits') })),
      ...events.filter(e => m(e.title) || m(e.location)).slice(0, 4).map(e => ({ id: e.id, group: 'Events', icon: <CalendarDays size={15} />, title: e.title, sub: e.date, run: () => { close(); openEvent({ id: e.id }) } })),
    ]
    return res
  }, [q, tasks, projects, notes, goals, habits, events, prefs.theme])
  const runAdd = () => { close(); openQuickAdd({}); setTimeout(() => { const el = document.querySelector<HTMLInputElement>('[data-testid=quick-input]'); if (el && q.trim()) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(el, q.trim()); el.dispatchEvent(new Event('input', { bubbles: true })) } }, 60) }
  let lastGroup = ''
  return <Modal open={palette} onClose={close} wide label="Command palette">
    <div className="-mx-5 -mt-4">
      <div className="flex items-center gap-3 px-5 h-14 border-b border-ink-800"><Search size={17} className="text-ink-500" />
        <input autoFocus className="flex-1 bg-transparent outline-none text-[15px] text-ink-50 placeholder:text-ink-500" placeholder="Search tasks, projects, notes… or type a command" value={q} onChange={e => { setQ(e.target.value); setSel(0) }} data-testid="palette-input"
          onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(rows.length - 1, s + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) } if (e.key === 'Enter') { e.preventDefault(); const r = rows[sel]; if (r?.id === 'a-task') runAdd(); else r?.run() } }} aria-label="Search" />
      </div>
      <div className="max-h-[60vh] overflow-y-auto py-2" role="listbox">
        {rows.length === 0 && <div className="py-10 text-center text-sm text-ink-500">No results for “{q}”.</div>}
        {rows.map((r, i) => { const head = r.group !== lastGroup ? (lastGroup = r.group) : null; return <div key={r.group + r.id}>
          {head && <div className="px-5 pt-3 pb-1 text-[10.5px] uppercase tracking-[0.16em] text-ink-500">{head}</div>}
          <button role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => r.id === 'a-task' ? runAdd() : r.run()} className={cx('w-full flex items-center gap-3 px-5 py-2 text-left text-sm', i === sel ? 'bg-ink-800 text-ink-50' : 'text-ink-300')}>
            <span className="text-ink-500">{r.icon}</span><span className="flex-1 truncate">{r.title}</span>{r.sub && <span className="text-xs text-ink-500 truncate max-w-[40%]">{r.sub}</span>}{i === sel && <CornerDownLeft size={13} className="text-ink-500" />}
          </button></div> })}
      </div>
      <div className="px-5 py-2 border-t border-ink-800 text-[11px] text-ink-500 flex gap-4"><span><span className="kbd">↑↓</span> navigate</span><span><span className="kbd">Enter</span> open</span><span><span className="kbd">Q</span> quick add</span><span><span className="kbd">Esc</span> close</span></div>
    </div>
  </Modal>
}
