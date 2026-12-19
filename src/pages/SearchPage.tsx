import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, CheckSquare, Hash, NotebookPen, Target, Repeat2 } from 'lucide-react'
import { useData } from '../lib/store'
import { useToday, useLookups } from '../lib/selectors'
import { addDays } from '../lib/dates'
import { htmlToText } from '../lib/util'
import { TaskItem } from '../components/TaskItem'
import { PageHeader, Empty } from '../components/ui'

export function SearchPage() {
  const tasks = useData('tasks'), projects = useData('projects'), notes = useData('notes'), goals = useData('goals'), habits = useData('habits'), labels = useData('labels')
  const today = useToday(); useLookups()
  const [q, setQ] = useState(''); const [types, setTypes] = useState({ tasks: true, projects: true, notes: true, goals: true, habits: true })
  const [f, setF] = useState({ date: 'any', priority: 'any', project: 'any', label: 'any', status: 'open' })
  const s = q.trim().toLowerCase(); const m = (x: string) => !s || x.toLowerCase().includes(s)
  const taskRes = useMemo(() => tasks.filter(t => {
    if (!m(t.title + ' ' + t.description + ' ' + t.comments.map(c => c.text).join(' '))) return false
    if (f.status === 'open' && (t.completed || t.archived)) return false
    if (f.status === 'completed' && !t.completed) return false
    if (f.status === 'archived' && !t.archived) return false
    if (f.priority !== 'any' && t.priority !== Number(f.priority)) return false
    if (f.project !== 'any' && (t.projectId ?? 'inbox') !== f.project) return false
    if (f.label !== 'any' && !t.labelIds.includes(f.label)) return false
    if (f.date === 'overdue' && !(t.dueDate && t.dueDate < today)) return false
    if (f.date === 'today' && t.dueDate !== today) return false
    if (f.date === 'week' && !(t.dueDate && t.dueDate >= today && t.dueDate <= addDays(today, 6))) return false
    if (f.date === 'none' && t.dueDate) return false
    return true
  }).slice(0, 200), [tasks, s, f, today])
  const anyFilter = s || Object.entries(f).some(([k, v]) => v !== (k === 'status' ? 'open' : 'any'))
  return <><PageHeader icon={<Search size={24} className="text-ink-400" />} title="Search" subtitle="Across tasks, projects, notes, goals and habits." />
    <div className="relative mb-3"><Search size={16} className="absolute left-3.5 top-3 text-ink-500" /><input autoFocus className="input !h-11 !pl-10 text-base" placeholder="Search everything…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" data-testid="search-input" /></div>
    <div className="flex flex-wrap gap-2 mb-2">{(Object.keys(types) as (keyof typeof types)[]).map(k => <button key={k} aria-pressed={types[k]} onClick={() => setTypes({ ...types, [k]: !types[k] })} className={`chip !h-7 !px-2.5 capitalize ${types[k] ? '!border-ink-300 !text-ink-50' : ''}`}>{k}</button>)}</div>
    <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-6 text-xs">
      <select className="input !h-8 text-xs" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} aria-label="Date"><option value="any">Any date</option><option value="overdue">Overdue</option><option value="today">Today</option><option value="week">Next 7 days</option><option value="none">No date</option></select>
      <select className="input !h-8 text-xs" value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })} aria-label="Priority"><option value="any">Any priority</option>{[1, 2, 3, 4].map(p => <option key={p} value={p}>P{p}</option>)}</select>
      <select className="input !h-8 text-xs" value={f.project} onChange={e => setF({ ...f, project: e.target.value })} aria-label="Project"><option value="any">Any project</option><option value="inbox">Inbox</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <select className="input !h-8 text-xs" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} aria-label="Label"><option value="any">Any label</option>{labels.map(l => <option key={l.id} value={l.id}>@{l.name}</option>)}</select>
      <select className="input !h-8 text-xs" value={f.status} onChange={e => setF({ ...f, status: e.target.value })} aria-label="Status"><option value="open">Open</option><option value="completed">Completed</option><option value="archived">Archived</option><option value="any">Any status</option></select>
    </div>
    {!anyFilter ? <Empty icon={<Search size={20} />} title="Start typing to search" body="Tip: press ⌘K / Ctrl+K anywhere for instant search and commands." /> : <div className="space-y-8">
      {types.tasks && <section><h2 className="label flex items-center gap-1.5"><CheckSquare size={12} />Tasks · {taskRes.length}</h2>{taskRes.length ? taskRes.map(t => <TaskItem key={t.id} task={t} showProject draggable={false} />) : <div className="text-sm text-ink-500">No tasks.</div>}</section>}
      {types.projects && s && <Group title="Projects" icon={<Hash size={12} />} items={projects.filter(p => m(p.name + ' ' + p.description)).map(p => ({ id: p.id, title: p.name, to: '/project/' + p.id }))} />}
      {types.notes && s && <Group title="Notes" icon={<NotebookPen size={12} />} items={notes.filter(n => m(n.title + ' ' + htmlToText(n.html) + ' ' + n.tags.join(' '))).map(n => ({ id: n.id, title: n.title || 'Untitled', to: '/notes?open=' + n.id, sub: htmlToText(n.html).slice(0, 90) }))} />}
      {types.goals && s && <Group title="Goals" icon={<Target size={12} />} items={goals.filter(g => m(g.title + ' ' + g.description)).map(g => ({ id: g.id, title: g.title, to: '/goals' }))} />}
      {types.habits && s && <Group title="Habits" icon={<Repeat2 size={12} />} items={habits.filter(h => m(h.name + ' ' + h.description)).map(h => ({ id: h.id, title: h.name, to: '/habits' }))} />}
    </div>}
  </>
}
function Group({ title, icon, items }: { title: string; icon: React.ReactNode; items: { id: string; title: string; to: string; sub?: string }[] }) {
  return <section><h2 className="label flex items-center gap-1.5">{icon}{title} · {items.length}</h2>{items.length ? <div className="space-y-1">{items.slice(0, 30).map(i => <Link key={i.id} to={i.to} className="block rounded-lg px-3 py-2 hover:bg-ink-900"><div className="text-sm text-ink-100">{i.title}</div>{i.sub && <div className="text-xs text-ink-500 truncate">{i.sub}</div>}</Link>)}</div> : <div className="text-sm text-ink-500">None.</div>}</section>
}
