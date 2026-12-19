import { useState } from 'react'
import { Project, ProjectStatus } from '../lib/types'
import { useData } from '../lib/store'
import { createProject, updateProject, PROJECT_COLORS, createFolder } from '../lib/actions'
import { Modal, Field, ColorDots, toast } from './ui'
import { PROJECT_ICONS, ProjectIcon } from './icons'
import { cx } from '../lib/util'

export function ProjectEditor({ project, onClose, onCreated }: { project?: Project; onClose: () => void; onCreated?: (p: Project) => void }) {
  const folders = useData('folders')
  const [f, setF] = useState({ name: project?.name ?? '', description: project?.description ?? '', color: project?.color ?? PROJECT_COLORS[0], icon: project?.icon ?? 'circle', startDate: project?.startDate ?? '', targetDate: project?.targetDate ?? '', status: project?.status ?? 'active' as ProjectStatus, folderId: project?.folderId ?? '', favorite: project?.favorite ?? false })
  const [newFolder, setNewFolder] = useState('')
  const [err, setErr] = useState<string | null>(null)
  function save() {
    if (!f.name.trim()) { setErr('Give the project a name.'); return }
    if (f.startDate && f.targetDate && f.targetDate < f.startDate) { setErr('Target date is before the start date.'); return }
    let folderId: string | null = f.folderId || null
    if (folderId === '__new') folderId = newFolder.trim() ? createFolder(newFolder.trim()).id : null
    const data = { ...f, name: f.name.trim(), startDate: f.startDate || null, targetDate: f.targetDate || null, folderId }
    if (project) { updateProject(project.id, data); toast('Project saved') }
    else { const p = createProject(data); toast(`Project “${p.name}” created`); onCreated?.(p) }
    onClose()
  }
  return <Modal open onClose={onClose} title={project ? 'Edit project' : 'New project'} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save} data-testid="project-save">{project ? 'Save' : 'Create project'}</button></>}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); save() }}>
      <Field label="Name" error={err}><input className="input" autoFocus value={f.name} onChange={e => { setF({ ...f, name: e.target.value }); setErr(null) }} placeholder="e.g. Home renovation" data-testid="project-name" /></Field>
      <Field label="Description"><textarea className="textarea" rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="Color"><ColorDots colors={PROJECT_COLORS} value={f.color} onChange={color => setF({ ...f, color })} /></Field>
      <Field label="Icon"><div className="flex flex-wrap gap-1.5">{PROJECT_ICONS.map(i => <button type="button" key={i} aria-label={i} aria-pressed={f.icon === i} onClick={() => setF({ ...f, icon: i })} className={cx('h-8 w-8 rounded-lg border flex items-center justify-center', f.icon === i ? 'border-ink-300 bg-ink-800' : 'border-ink-700')}><ProjectIcon name={i} size={15} color={f.color} /></button>)}</div></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start date"><input type="date" className="input" value={f.startDate} onChange={e => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label="Target date"><input type="date" className="input" value={f.targetDate} onChange={e => setF({ ...f, targetDate: e.target.value })} /></Field>
        <Field label="Status"><select className="input" value={f.status} onChange={e => setF({ ...f, status: e.target.value as ProjectStatus })}><option value="active">Active</option><option value="on_hold">On hold</option><option value="completed">Completed</option><option value="archived">Archived</option></select></Field>
        <Field label="Folder"><select className="input" value={f.folderId} onChange={e => setF({ ...f, folderId: e.target.value })}><option value="">No folder</option>{folders.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="__new">+ New folder…</option></select></Field>
      </div>
      {f.folderId === '__new' && <Field label="New folder name"><input className="input" value={newFolder} onChange={e => setNewFolder(e.target.value)} placeholder="e.g. Personal" /></Field>}
      <label className="flex items-center gap-2 text-sm text-ink-300"><input type="checkbox" checked={f.favorite} onChange={e => setF({ ...f, favorite: e.target.checked })} />Show in Favorites</label>
    </form>
  </Modal>
}
