import { useState } from 'react'
import { Task } from '../lib/types'
import { useData } from '../lib/store'
import { moveTask } from '../lib/actions'
import { Modal, Field, toast } from './ui'

/** Touch-friendly alternative to drag and drop: move a task to any project/section, or under another task. */
export function MoveDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const projects = useData('projects').filter(p => p.status !== 'archived'), sections = useData('sections'), tasks = useData('tasks')
  const [projectId, setP] = useState<string | null>(task.projectId)
  const [sectionId, setS] = useState<string | null>(task.sectionId)
  const [parentId, setParent] = useState<string | null>(task.parentId)
  const secs = sections.filter(s => s.projectId === projectId).sort((a, b) => a.order - b.order)
  const parents = tasks.filter(t => t.id !== task.id && t.projectId === projectId && !t.completed && !t.archived && !isDesc(t.id))
  function isDesc(id: string): boolean { let cur = tasks.find(t => t.id === id); while (cur?.parentId) { if (cur.parentId === task.id) return true; cur = tasks.find(t => t.id === cur!.parentId) } return false }
  return <Modal open onClose={onClose} title="Move task" footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={() => { moveTask(task.id, { projectId, sectionId, parentId }); toast('Task moved', { undo: true }); onClose() }}>Move</button></>}>
    <div className="space-y-4">
      <Field label="Project"><select className="input" value={projectId ?? ''} onChange={e => { setP(e.target.value || null); setS(null); setParent(null) }}><option value="">Inbox</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      {secs.length > 0 && <Field label="Section"><select className="input" value={sectionId ?? ''} onChange={e => setS(e.target.value || null)} disabled={!!parentId}><option value="">No section</option>{secs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
      <Field label="Make it a subtask of" hint="Optional — nests this task under another one."><select className="input" value={parentId ?? ''} onChange={e => setParent(e.target.value || null)}><option value="">— Not a subtask —</option>{parents.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></Field>
    </div>
  </Modal>
}
