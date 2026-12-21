import { useState } from 'react'
import { Target, Plus, MoreHorizontal, Pencil, Trash2, Check, X, Link2 } from 'lucide-react'
import { Goal, GoalPeriod } from '../lib/types'
import { useData, usePrefs } from '../lib/store'
import { saveGoal, deleteGoal } from '../lib/actions'
import { goalProgress, useToday } from '../lib/selectors'
import { formatDate, diffDays } from '../lib/dates'
import { uid, cx } from '../lib/util'
import { Link } from 'react-router-dom'
import { PageHeader, Empty, Modal, Field, Menu, MenuItem, MenuSep, confirmDialog, toast, Progress, Segmented } from '../components/ui'

const PERIODS: { v: GoalPeriod; l: string }[] = [{ v: 'daily', l: 'Daily' }, { v: 'weekly', l: 'Weekly' }, { v: 'monthly', l: 'Monthly' }, { v: 'yearly', l: 'Yearly' }, { v: 'long', l: 'Long-term' }]
export function GoalsPage() {
  const goals = useData('goals'), projects = useData('projects'), tasks = useData('tasks'), notes = useData('notes'); const prefs = usePrefs(); const today = useToday()
  const [edit, setEdit] = useState<Partial<Goal> | null>(null)
  const [filter, setFilter] = useState<'all' | GoalPeriod>('all')
  const [status, setStatus] = useState<'active' | 'done'>('active')
  const list = goals.filter(g => (filter === 'all' || g.period === filter) && (status === 'active' ? g.status === 'active' || g.status === 'paused' : g.status === 'achieved' || g.status === 'dropped'))
  return <><PageHeader icon={<Target size={24} className="text-ink-400" />} title="Goals" subtitle="Milestones, linked projects and honest progress." actions={<button className="btn-primary" onClick={() => setEdit({})} data-testid="new-goal"><Plus size={15} />New goal</button>} />
    <div className="flex flex-wrap gap-2 mb-5"><Segmented label="Period" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, ...PERIODS.map(p => ({ value: p.v, label: p.l }))]} /><Segmented label="Status" value={status} onChange={setStatus} options={[{ value: 'active', label: 'In progress' }, { value: 'done', label: 'Closed' }]} /></div>
    {!list.length ? <Empty icon={<Target size={20} />} title="No goals here" body="Set a goal, break it into milestones, and link the projects that move it forward." action={<button className="btn-primary" onClick={() => setEdit({ period: filter === 'all' ? 'monthly' : filter })}>Create a goal</button>} /> :
      <div className="grid md:grid-cols-2 gap-4">{list.map(g => { const pr = goalProgress(g, projects, tasks); const left = g.targetDate ? diffDays(g.targetDate, today) : null
        return <div key={g.id} className="card p-5" data-testid="goal-card">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="text-[10px] uppercase tracking-[0.16em] text-ink-500">{PERIODS.find(p => p.v === g.period)?.l}{g.status !== 'active' && ` · ${g.status}`}</div><div className="text-base font-semibold text-ink-50 mt-1">{g.title}</div></div>
            <Menu label="Goal actions" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Actions for ${g.title}`}><MoreHorizontal size={15} /></button>}>{c => <>
              <MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setEdit(g) }}>Edit</MenuItem>
              {g.status !== 'achieved' && <MenuItem icon={<Check size={14} />} onClick={() => { c(); saveGoal({ ...g, status: 'achieved' }); toast('Goal achieved — well done', { undo: true }) }}>Mark achieved</MenuItem>}
              {g.status !== 'active' && <MenuItem icon={<Target size={14} />} onClick={() => { c(); saveGoal({ ...g, status: 'active' }) }}>Reopen</MenuItem>}
              <MenuSep /><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); if (await confirmDialog({ title: `Delete “${g.title}”?`, body: 'Linked projects and notes are kept.', confirm: 'Delete', danger: true })) { deleteGoal(g.id); toast('Goal deleted', { undo: true }) } }}>Delete</MenuItem></>}</Menu></div>
          {g.description && <p className="text-sm text-ink-400 mt-2">{g.description}</p>}
          <div className="flex items-center gap-3 mt-4"><Progress pct={pr.pct} className="flex-1" /><span className="text-sm text-ink-100 tabular-nums">{pr.pct}%</span></div>
          <div className="flex justify-between text-[11px] text-ink-500 mt-1.5"><span>{pr.basis}</span>{g.targetDate && <span className={cx(left! < 0 && g.status === 'active' && 'text-red-400')}>{left! < 0 ? `${-left!}d past target` : left === 0 ? 'Due today' : `${left}d left`} · {formatDate(g.targetDate, prefs.dateFormat)}</span>}</div>
          {g.milestones.length > 0 && <div className="mt-4 space-y-1">{g.milestones.map(m => <button key={m.id} className="w-full flex items-center gap-2.5 text-sm text-left py-1 group" onClick={() => saveGoal({ ...g, milestones: g.milestones.map(x => x.id === m.id ? { ...x, done: !x.done } : x) })} aria-pressed={m.done}>
            <span className={cx('h-4 w-4 rounded border flex items-center justify-center', m.done ? 'bg-ink-50 border-ink-50 text-ink-950' : 'border-ink-600 group-hover:border-ink-300')}>{m.done && <Check size={11} strokeWidth={3} />}</span><span className={cx(m.done ? 'text-ink-500 line-through' : 'text-ink-200')}>{m.title}</span></button>)}</div>}
          {(g.projectIds.length > 0 || notes.some(n => n.goalId === g.id)) && <div className="flex flex-wrap gap-1.5 mt-4">{g.projectIds.map(id => projects.find(p => p.id === id)).filter(Boolean).map(p => <Link key={p!.id} to={'/project/' + p!.id} className="chip !h-6 hover:border-ink-500"><span className="h-1.5 w-1.5 rounded-full" style={{ background: p!.color }} />{p!.name}</Link>)}{notes.filter(n => n.goalId === g.id).map(n => <Link key={n.id} to={'/notes?open=' + n.id} className="chip !h-6 hover:border-ink-500"><Link2 size={10} />{n.title || 'Note'}</Link>)}</div>}
        </div> })}</div>}
    {edit && <GoalEditor g={edit} onClose={() => setEdit(null)} />}
  </>
}
function GoalEditor({ g, onClose }: { g: Partial<Goal>; onClose: () => void }) {
  const projects = useData('projects')
  const [f, setF] = useState({ title: g.title ?? '', description: g.description ?? '', period: g.period ?? 'monthly' as GoalPeriod, targetDate: g.targetDate ?? '', status: g.status ?? 'active' as Goal['status'], milestones: g.milestones ?? [], projectIds: g.projectIds ?? [], manualProgress: g.manualProgress ?? 0 })
  const [ms, setMs] = useState(''); const [err, setErr] = useState('')
  function save() { if (!f.title.trim()) { setErr('Name the goal.'); return } saveGoal({ ...f, id: g.id, title: f.title.trim(), targetDate: f.targetDate || null }); toast(g.id ? 'Goal saved' : 'Goal created'); onClose() }
  return <Modal open onClose={onClose} title={g.id ? 'Edit goal' : 'New goal'} wide footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save} data-testid="goal-save">Save</button></>}>
    <div className="space-y-4">
      <Field label="Goal" error={err}><input className="input" autoFocus value={f.title} onChange={e => { setF({ ...f, title: e.target.value }); setErr('') }} placeholder="e.g. Run a half marathon" data-testid="goal-title" /></Field>
      <Field label="Description"><textarea className="textarea" rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Period"><select className="input" value={f.period} onChange={e => setF({ ...f, period: e.target.value as GoalPeriod })}>{PERIODS.map(p => <option key={p.v} value={p.v}>{p.l}</option>)}</select></Field>
        <Field label="Target date"><input type="date" className="input" value={f.targetDate} onChange={e => setF({ ...f, targetDate: e.target.value })} /></Field>
        <Field label="Status"><select className="input" value={f.status} onChange={e => setF({ ...f, status: e.target.value as Goal['status'] })}><option value="active">Active</option><option value="paused">Paused</option><option value="achieved">Achieved</option><option value="dropped">Dropped</option></select></Field>
      </div>
      <div><span className="label">Milestones</span>
        <div className="space-y-1 mb-2">{f.milestones.map(m => <div key={m.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={m.done} onChange={() => setF(p => ({ ...p, milestones: p.milestones.map(x => x.id === m.id ? { ...x, done: !x.done } : x) }))} /><input className="flex-1 bg-transparent outline-none text-ink-200" value={m.title} onChange={e => { const v = e.target.value; setF(p => ({ ...p, milestones: p.milestones.map(x => x.id === m.id ? { ...x, title: v } : x) })) }} /><button onClick={() => setF(p => ({ ...p, milestones: p.milestones.filter(x => x.id !== m.id) }))} className="text-ink-500 hover:text-red-400" aria-label="Remove milestone"><X size={13} /></button></div>)}</div>
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (ms.trim()) { const m = { id: uid(), title: ms.trim(), done: false }; setF(p => ({ ...p, milestones: [...p.milestones, m] })); setMs('') } }}><input className="input" placeholder="Add milestone" value={ms} onChange={e => setMs(e.target.value)} data-testid="milestone-input" /><button className="btn-outline">Add</button></form></div>
      <div><span className="label">Related projects</span><div className="flex flex-wrap gap-1.5">{projects.map(p => <button type="button" key={p.id} aria-pressed={f.projectIds.includes(p.id)} onClick={() => setF({ ...f, projectIds: f.projectIds.includes(p.id) ? f.projectIds.filter(x => x !== p.id) : [...f.projectIds, p.id] })} className={cx('chip !h-7 !px-2.5', f.projectIds.includes(p.id) && '!border-ink-300 !text-ink-50 bg-ink-800')}><span className="h-1.5 w-1.5 rounded-full" style={{ background: p.color }} />{p.name}</button>)}{!projects.length && <span className="text-xs text-ink-500">No projects yet.</span>}</div></div>
      {!f.milestones.length && !f.projectIds.length && <Field label={`Manual progress — ${f.manualProgress}%`} hint="Progress comes from milestones when you add any, otherwise from linked projects' tasks, otherwise this slider."><input type="range" min={0} max={100} step={5} value={f.manualProgress} onChange={e => setF({ ...f, manualProgress: Number(e.target.value) })} className="w-full accent-current" /></Field>}
    </div>
  </Modal>
}
