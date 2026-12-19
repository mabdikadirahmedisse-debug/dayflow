import { Task } from './types'
import { addDays } from './dates'

export interface FilterCtx { today: string; projectName: (id: string | null) => string; labelName: (id: string) => string; projectAncestors?: never }
type Node = { op: 'and' | 'or'; a: Node; b: Node } | { op: 'not'; a: Node } | { op: 'atom'; text: string }

function tokenize(q: string): string[] {
  const out: string[] = []; let buf = ''
  const flush = () => { if (buf.trim()) out.push(buf.trim()); buf = '' }
  for (const ch of q) { if ('()&|!'.includes(ch)) { flush(); out.push(ch) } else if (ch === ',') { flush(); out.push('|') } else buf += ch }
  flush(); return out
}
export function parseFilter(q: string): Node {
  const t = tokenize(q); let i = 0
  if (!t.length) throw new Error('The filter is empty.')
  const peek = () => t[i]
  function or(): Node { let n = and(); while (peek() === '|') { i++; n = { op: 'or', a: n, b: and() } } return n }
  function and(): Node { let n = not(); while (peek() === '&') { i++; n = { op: 'and', a: n, b: not() } } return n }
  function not(): Node { if (peek() === '!') { i++; return { op: 'not', a: not() } } return prim() }
  function prim(): Node {
    const x = t[i++]
    if (x === undefined) throw new Error('The filter ends unexpectedly.')
    if (x === '(') { const n = or(); if (t[i++] !== ')') throw new Error('Missing closing parenthesis.'); return n }
    if ([')', '&', '|'].includes(x)) throw new Error(`Unexpected “${x}”.`)
    validateAtom(x); return { op: 'atom', text: x }
  }
  const n = or(); if (i < t.length) throw new Error(`Unexpected “${t[i]}”.`); return n
}
const ATOMS = [/^today$/, /^tomorrow$/, /^overdue$/, /^no date$/, /^has date$/, /^(next )?\d+ days$/, /^p[1-4]$/, /^no priority$/, /^@.+$/, /^no labels?$/, /^#.+$/, /^##.+$/, /^inbox$/, /^search:.+$/, /^recurring$/, /^subtasks?$/, /^completed$/, /^has time$/, /^no time$/, /^(due )?(before|after|on|date):\s*\d{4}-\d{2}-\d{2}$/, /^has reminders?$/]
function validateAtom(a: string) {
  const x = a.toLowerCase().trim()
  if (!ATOMS.some(r => r.test(x))) throw new Error(`Unknown filter term “${a}”. Try: today, overdue, p1, @label, #project, no date, 7 days, search: word.`)
}
const low = (s: string) => s.toLowerCase().replace(/[_-]+/g, ' ').trim()
function atom(text: string, t: Task, c: FilterCtx): boolean {
  const x = text.toLowerCase().trim()
  if (x === 'today') return !!t.dueDate && t.dueDate <= c.today && !t.completed // includes overdue like the Today view
  if (x === 'tomorrow') return t.dueDate === addDays(c.today, 1)
  if (x === 'overdue') return !!t.dueDate && t.dueDate < c.today && !t.completed
  if (x === 'no date') return !t.dueDate
  if (x === 'has date') return !!t.dueDate
  if (x === 'has time') return !!t.dueTime
  if (x === 'no time') return !t.dueTime
  let m = /^(?:next )?(\d+) days$/.exec(x); if (m) return !!t.dueDate && t.dueDate >= c.today && t.dueDate <= addDays(c.today, Number(m[1]) - 1)
  m = /^p([1-4])$/.exec(x); if (m) return t.priority === Number(m[1])
  if (x === 'no priority') return t.priority === 4
  if (x.startsWith('@')) return t.labelIds.some(id => low(c.labelName(id)) === low(x.slice(1)))
  if (x === 'no label' || x === 'no labels') return t.labelIds.length === 0
  if (x === 'inbox') return t.projectId === null
  if (x.startsWith('#')) return !!t.projectId && low(c.projectName(t.projectId)) === low(x.replace(/^#+/, ''))
  if (x.startsWith('search:')) { const q = x.slice(7).trim(); return (t.title + ' ' + t.description).toLowerCase().includes(q) }
  if (x === 'recurring') return !!t.recurrence
  if (x === 'subtask' || x === 'subtasks') return !!t.parentId
  if (x === 'completed') return t.completed
  if (x === 'has reminder' || x === 'has reminders') return t.reminders.length > 0
  m = /^(?:due )?(before|after|on|date):\s*(\d{4}-\d{2}-\d{2})$/.exec(x)
  if (m) { if (!t.dueDate) return false; return m[1] === 'before' ? t.dueDate < m[2] : m[1] === 'after' ? t.dueDate > m[2] : t.dueDate === m[2] }
  return false
}
export function evalFilter(n: Node, t: Task, c: FilterCtx): boolean {
  switch (n.op) {
    case 'and': return evalFilter(n.a, t, c) && evalFilter(n.b, t, c)
    case 'or': return evalFilter(n.a, t, c) || evalFilter(n.b, t, c)
    case 'not': return !evalFilter(n.a, t, c)
    case 'atom': return atom(n.text, t, c)
  }
}
/** Returns matching tasks; completed tasks are hidden unless the query mentions “completed”. */
export function runFilter(q: string, tasks: Task[], c: FilterCtx): { tasks: Task[]; error: string | null } {
  try {
    const n = parseFilter(q); const wantDone = /completed/i.test(q)
    return { tasks: tasks.filter(t => !t.archived && (wantDone || !t.completed) && evalFilter(n, t, c)), error: null }
  } catch (e) { return { tasks: [], error: (e as Error).message } }
}
