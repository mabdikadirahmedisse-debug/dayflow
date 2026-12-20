import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Project } from '../lib/types'
import { useData } from '../lib/store'
import { duplicateProject, DEFAULT_DUPLICATE, DuplicateOptions } from '../lib/actions'
import { Modal, Field, toast } from './ui'

/** Lets the user choose what a project copy includes. Every copied record gets a new id. */
export function DuplicateProjectDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const nav = useNavigate()
  const tasks = useData('tasks').filter(t => t.projectId === project.id && !t.archived)
  const sections = useData('sections').filter(s => s.projectId === project.id)
  const [o, setO] = useState<DuplicateOptions>(DEFAULT_DUPLICATE)
  const [name, setName] = useState(`${project.name} (copy)`)
  const open = tasks.filter(t => !t.completed), done = tasks.length - open.length, subs = tasks.filter(t => t.parentId).length
  const count = !o.tasks ? 0 : tasks.filter(t => (o.completed || !t.completed) && (o.subtasks || !t.parentId)).length
  const opt = (k: keyof DuplicateOptions, label: string, hint?: string, disabled = false) =>
    <label className={`flex items-start gap-3 py-2 ${disabled ? 'opacity-40' : ''}`}>
      <input type="checkbox" className="mt-1" checked={o[k] && !disabled} disabled={disabled} onChange={e => setO({ ...o, [k]: e.target.checked })} data-testid={'dup-' + k} />
      <span><span className="text-sm text-ink-100">{label}</span>{hint && <span className="block text-xs text-ink-500">{hint}</span>}</span>
    </label>
  return <Modal open onClose={onClose} title="Duplicate project" footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
    <button className="btn-primary" data-testid="dup-confirm" disabled={!name.trim()} onClick={() => {
      const p = duplicateProject(project.id, o, name); onClose()
      if (p) { toast(`Created “${p.name}” with ${count} task${count === 1 ? '' : 's'}`, { undo: true }); nav('/project/' + p.id) }
      else toast('This project no longer exists — it may have been deleted on another device.', { kind: 'err' })
    }}>Duplicate</button></>}>
    <div className="space-y-3">
      <Field label="New project name"><input className="input" value={name} onChange={e => setName(e.target.value)} data-testid="dup-name" /></Field>
      <div className="divide-y divide-ink-800">
        {opt('sections', `Sections (${sections.length})`)}
        {opt('tasks', `Tasks (${open.length} open)`)}
        {opt('subtasks', `Subtasks (${subs})`, 'Kept under their parent task.', !o.tasks)}
        {opt('completed', `Completed tasks (${done})`, undefined, !o.tasks)}
        {opt('labels', 'Labels on tasks', undefined, !o.tasks)}
        {opt('dates', 'Due dates, repeats and reminders', 'Turn off to use the project as a template.', !o.tasks)}
        {opt('comments', 'Comments', undefined, !o.tasks)}
      </div>
      <p className="text-xs text-ink-500">The copy is completely separate: editing or deleting it never changes the original. {o.tasks ? `${count} task${count === 1 ? '' : 's'} will be copied.` : ''}</p>
    </div>
  </Modal>
}
