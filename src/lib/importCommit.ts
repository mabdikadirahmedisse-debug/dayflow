import { tx, getState } from './store'
import { createTask, newProjectDefaults, PROJECT_COLORS } from './actions'
import type { ImportItem } from './importDoc'
import type { Section, Note } from './types'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface CommitOptions {
  /** Project names chosen by the user, keyed by the group name found in the file. */
  names: Record<string, string>
  sections: boolean
  note: { title: string; text: string } | null
}

/** Adds the chosen items in one undoable step. Existing projects and sections with the same name are reused. */
export function commitImport(items: ImportItem[], o: CommitOptions): { tasks: number; projects: string[]; newProjects: number; noteId: string | null } {
  return tx(`Imported ${items.length} task${items.length === 1 ? '' : 's'}`, t => {
    const data = getState().data
    const byName = new Map(data.projects.filter(p => p.status !== 'archived').map(p => [p.name.trim().toLowerCase(), p.id]))
    const sectionIds = new Map(data.sections.map(s => [`${s.projectId}|${s.name.trim().toLowerCase()}`, s.id]))
    const sectionCount = new Map<string, number>()
    data.sections.forEach(s => sectionCount.set(s.projectId, (sectionCount.get(s.projectId) ?? 0) + 1))
    let projectCount = data.projects.length, newProjects = 0
    const projectFor = new Map<string, string>()
    const usedProjects: string[] = []
    const projectId = (group: string) => {
      const name = (o.names[group] ?? group).trim() || 'Imported'
      let id = projectFor.get(name.toLowerCase()) ?? byName.get(name.toLowerCase())
      if (!id) {
        id = t.insert('projects', newProjectDefaults({ name: name.slice(0, 60), order: ++projectCount, color: PROJECT_COLORS[projectCount % PROJECT_COLORS.length] })).id
        newProjects++
      }
      projectFor.set(name.toLowerCase(), id)
      if (!usedProjects.includes(id)) usedProjects.push(id)
      return id
    }
    const sectionId = (pid: string, name: string | null) => {
      if (!o.sections || !name) return null
      const k = `${pid}|${name.toLowerCase()}`
      let id = sectionIds.get(k)
      if (!id) {
        const n = (sectionCount.get(pid) ?? 0) + 1; sectionCount.set(pid, n)
        id = t.insert('sections', { projectId: pid, name, order: n } as Omit<Section, 'id' | 'createdAt' | 'updatedAt'>).id
        sectionIds.set(k, id)
      }
      return id
    }
    const taskIds = new Map<string, string>()
    let n = 0
    const base = Date.now()
    for (const it of items) {
      const pid = projectId(it.group)
      const parentId = it.parentKey ? taskIds.get(it.parentKey) ?? null : null
      const task = createTask({
        title: it.title.trim(), description: it.notes, dueDate: it.dueDate, priority: it.priority,
        projectId: pid, sectionId: parentId ? null : sectionId(pid, it.section), parentId, order: base + n,
      }, t)
      taskIds.set(it.key, task.id); n++
    }
    let noteId: string | null = null
    if (o.note && o.note.text.trim()) {
      const html = o.note.text.split('\n').filter(l => l.trim()).map(l => `<p>${esc(l)}</p>`).join('')
      noteId = t.insert('notes', { title: o.note.title.slice(0, 120), html, folderId: null, tags: ['imported'], pinned: false, archived: false, projectId: usedProjects.length === 1 ? usedProjects[0] : null, goalId: null } as Omit<Note, 'id' | 'createdAt' | 'updatedAt'>).id
    }
    return { tasks: n, projects: usedProjects, newProjects, noteId }
  })
}
