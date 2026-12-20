import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { History, Plus, Pencil, Trash2, Undo2, RotateCcw, ArchiveRestore, ChevronDown, ChevronUp, X } from 'lucide-react'
import { Activity, ActivityItem } from '../lib/types'
import { useData, usePrefs } from '../lib/store'
import { restorable, restoreActivity, SNAPSHOT_DAYS } from '../lib/activity'
import { useToday } from '../lib/selectors'
import { relativeDay } from '../lib/dates'
import { cx } from '../lib/util'
import { PageHeader, Empty, Segmented, toast } from '../components/ui'

type Show = 'all' | 'tasks' | 'projects' | 'deleted'
const localDay = (iso: string, tz: string) => { try { return new Date(iso).toLocaleDateString('en-CA', { timeZone: tz }) } catch { return iso.slice(0, 10) } }
const ICON = { created: <Plus size={14} />, updated: <Pencil size={14} />, deleted: <Trash2 size={14} /> }

/** The account's private, chronological change history, with restore for deleted items. */
export function ActivityPage() {
  const activity = useData('activity'); const projects = useData('projects'); const prefs = usePrefs(); const today = useToday()
  const [params, setParams] = useSearchParams(); const projectId = params.get('project')
  const [show, setShow] = useState<Show>('all'); const [limit, setLimit] = useState(100)
  const project = projectId ? projects.find(p => p.id === projectId) : null
  const list = useMemo(() => [...activity]
    .filter(a => !projectId || a.projectIds.includes(projectId))
    .filter(a => show === 'all' || (show === 'deleted' ? a.items.some(i => i.op === 'deleted') : a.items.some(i => i.col === show)))
    .sort((x, y) => y.at.localeCompare(x.at)), [activity, projectId, show])
  const shown = list.slice(0, limit)
  const byDay: [string, Activity[]][] = []
  for (const a of shown) { const d = localDay(a.at, prefs.timezone); const last = byDay[byDay.length - 1]; if (last?.[0] === d) last[1].push(a); else byDay.push([d, [a]]) }

  return <>
    <PageHeader icon={<History size={24} className="text-ink-400" />} title="Activity"
      subtitle={<>Changes to your tasks, projects, sections and labels. Private to your account. Deleted items can be restored here for {SNAPSHOT_DAYS} days.</>}
      actions={<Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'tasks', label: 'Tasks' }, { value: 'projects', label: 'Projects' }, { value: 'deleted', label: 'Deleted' }]} />} />
    {projectId && <div className="mb-5 flex items-center gap-2 text-sm text-ink-300"><span>Project: <b className="text-ink-100">{project?.name ?? 'deleted project'}</b></span>
      <button className="btn-ghost !h-7 text-xs" onClick={() => setParams({})}><X size={12} />Show all activity</button>
      {project && <Link className="btn-ghost !h-7 text-xs" to={'/project/' + project.id}>Open project</Link>}</div>}
    {!shown.length ? <Empty icon={<History size={20} />} title="No activity yet" body={show === 'deleted' ? 'Nothing has been deleted.' : 'Changes you make from now on appear here, newest first, on every device you sign in to.'} /> :
      byDay.map(([d, items]) => <section key={d} className="mb-7">
        <h2 className="text-sm font-semibold text-ink-100 pb-1.5 border-b border-ink-800 mb-1">{relativeDay(d, today, prefs.dateFormat)} <span className="text-ink-500 font-normal">· {items.length}</span></h2>
        <ol className="relative">{items.map(a => <Entry key={a.id} a={a} />)}</ol>
      </section>)}
    {list.length > limit && <button className="btn-outline w-full" onClick={() => setLimit(l => l + 200)}>Load older activity</button>}
  </>
}

function Entry({ a }: { a: Activity }) {
  useData('tasks'); useData('projects') // re-evaluate "restorable" when records come back
  const [open, setOpen] = useState(false)
  const can = restorable(a)
  const icon = a.kind === 'undo' ? <Undo2 size={14} /> : a.kind === 'restore' || a.action.startsWith('Restored') ? <ArchiveRestore size={14} /> : ICON[dominant(a.items)]
  const visible = open ? a.items : a.items.slice(0, 3)
  return <li className="flex gap-3 py-3 border-b border-ink-800/60" data-testid="activity-entry">
    <span className={cx('mt-0.5 h-7 w-7 shrink-0 rounded-full border flex items-center justify-center', dominant(a.items) === 'deleted' && a.kind === 'do' ? 'border-red-500/30 text-red-300' : 'border-ink-700 text-ink-400')}>{icon}</span>
    <div className="flex-1 min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm text-ink-100 font-medium">{a.action}</span>
        <span className="text-xs text-ink-500">{new Date(a.at).toLocaleTimeString([], { timeStyle: 'short' })} · {a.actor} · {a.device}</span>
      </div>
      <ul className="mt-1 space-y-0.5">{visible.map((i, n) => <li key={i.id + n} className="text-[13px] text-ink-400 truncate"><ItemLine i={i} /></li>)}</ul>
      {a.count > 3 && <button className="mt-1 text-xs text-ink-500 hover:text-ink-200 flex items-center gap-1" onClick={() => setOpen(o => !o)}>{open ? <><ChevronUp size={12} />Show less</> : <><ChevronDown size={12} />{a.count - 3} more</>}</button>}
      {a.count > a.items.length && open && <div className="text-xs text-ink-500">…and {a.count - a.items.length} more not listed</div>}
    </div>
    <div className="shrink-0">
      {can > 0 ? <button className="btn-outline !h-8 text-xs" data-testid="activity-restore" aria-label={`Restore ${can} item${can === 1 ? '' : 's'} deleted by “${a.action}”`} onClick={() => { const n = restoreActivity(a.id); toast(n ? `Restored ${n} item${n === 1 ? '' : 's'}` : 'Nothing left to restore', { undo: n > 0 }) }}><RotateCcw size={13} />Restore</button>
        : a.restoredAt ? <span className="chip !h-6 text-[11px]">Restored</span> : null}
    </div>
  </li>
}
function dominant(items: ActivityItem[]): ActivityItem['op'] {
  return items.some(i => i.op === 'deleted') ? 'deleted' : items.some(i => i.op === 'created') ? 'created' : 'updated'
}
function ItemLine({ i }: { i: ActivityItem }) {
  const kind = i.col === 'tasks' ? 'Task' : i.col === 'projects' ? 'Project' : i.col === 'sections' ? 'Section' : 'Label'
  return <><span className="text-ink-500">{kind} {i.op}:</span> <span className="text-ink-200">{i.title || 'Untitled'}</span>{i.fields?.length ? <span className="text-ink-500"> — {i.fields.join(', ')}</span> : null}</>
}
