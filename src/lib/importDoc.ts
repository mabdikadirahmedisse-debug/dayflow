// Turns the contents of a document (a PDF's text, a spreadsheet's cells or plain text) into tasks the user reviews
// before anything is added. Everything here is plain code that runs on the device: no file is uploaded and no AI is used.
import { parseQuickAdd } from './nlp'
import { isValidYMD, fmtYMD } from './dates'
import type { Priority } from './types'

export type Cell = string | number | boolean | Date | null | undefined
export type Kind = 'lesson' | 'homework' | 'project' | 'deadline' | 'task'
export interface ImportItem {
  key: string
  title: string
  notes: string
  dueDate: string | null
  priority: Priority
  group: string
  section: string | null
  kind: Kind
  parentKey: string | null
}
export interface ImportResult {
  items: ImportItem[]
  /** Text that is not a task, kept so nothing in the document is lost (saved as a note if the user wants). */
  leftover: string
  method: 'planner' | 'table' | 'list' | 'empty'
  notices: string[]
}
export interface ImportCtx { today: string; dateFormat: 'MDY' | 'DMY' | 'YMD'; fileName: string }

// ---------------------------------------------------------------- helpers
const clean = (v: Cell): string => {
  if (v == null) return ''
  if (v instanceof Date) return isNaN(+v) ? '' : fmtYMD(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate())
  // Line breaks inside a cell become " / ", and empty pieces ("-", "–") between them are dropped.
  return String(v).replace(/\r/g, '').replace(/[ \t\u00a0]+/g, ' ').split(/\s*\n\s*|\s+\/\s+/).map(x => x.trim().replace(/\s+[-–—]$/, '')).filter(x => x && !/^[-–—_.]+$/.test(x)).join(' / ').trim()
}
/** Cells that mean "nothing here". */
const isBlank = (s: string) => !s || /^[-–—_.\s/]*$/.test(s) || /^(n\/?a|none|nil|yok|لا يوجد)$/i.test(s)
const cap = (s: string, n: number) => {
  if (s.length <= n) return s
  const cut = s.slice(0, n - 1), sp = cut.lastIndexOf(' ')
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/, '') + '…'
}
const titleCase = (s: string) => s.replace(/\s+/g, ' ').trim()
export const groupName = (s: string) => titleCase(s.replace(/\s*\|\s*/g, ' ').replace(/[:：]\s*$/, '')).slice(0, 60) || 'Imported'
const baseName = (f: string) => groupName(f.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ')) || 'Imported'

let seq = 0
const mkKey = () => `i${++seq}`

// ---------------------------------------------------------------- dates
const NUM_DATE = /(?<!\d)(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{2,4})(?!\d)/g

/** Decides day-first or month-first for a whole document from the dates that are unambiguous. */
export function detectDateOrder(texts: string[], pref: ImportCtx['dateFormat']): 'DMY' | 'MDY' {
  let dmy = 0, mdy = 0
  for (const t of texts) for (const m of t.matchAll(NUM_DATE)) {
    if (m[1].length === 4) continue
    const a = +m[1], b = +m[2]
    if (a > 12 && b <= 12) dmy++
    else if (b > 12 && a <= 12) mdy++
  }
  if (dmy !== mdy) return dmy > mdy ? 'DMY' : 'MDY'
  return pref === 'MDY' ? 'MDY' : 'DMY'
}

function ymd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000
  const s = fmtYMD(y, m, d)
  return isValidYMD(s) ? s : null
}

/** Finds the first date in a piece of text. Returns the date and the text without it. */
export function findDate(text: string, ctx: ImportCtx, order: 'DMY' | 'MDY'): { date: string | null; rest: string } {
  const s = text.trim()
  if (!s) return { date: null, rest: '' }
  const nums = [...s.matchAll(NUM_DATE)]
  if (nums.length) {
    // A range like "01/11/2027 – 01/15/2027": let the unambiguous half decide the order of both.
    let local = order
    for (const m of nums) { if (m[1].length === 4) continue; const a = +m[1], b = +m[2]; if (a > 12 && b <= 12) local = 'DMY'; else if (b > 12 && a <= 12) local = 'MDY' }
    const m = nums[0]
    const a = +m[1], b = +m[2], c = +m[3]
    const date = m[1].length === 4 ? ymd(a, b, c) : local === 'DMY' ? ymd(c, b, a) : ymd(c, a, b)
    if (date) return { date, rest: (s.slice(0, m.index) + ' ' + s.slice(m.index! + m[0].length)).replace(/\s+/g, ' ').trim() }
  }
  // Words: "next Monday", "Dec 22", "Sunday evening", "next week", Arabic "next week".
  const norm = s
    .replace(/\b(jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.(?=\d)/gi, '$1 ')
    .replace(/\b(the\s+)?following\s+week\b/i, 'next week')
    .replace(/الأسبوع\s+القادم/, 'next week')
    .replace(/\bnext\s+lesson\b|\bnext\s+session\b|\bnext\s+class\b/gi, ' ')
  const r = parseQuickAdd(norm, { today: ctx.today, projects: [], labels: [] })
  const dateTok = r.tokens.find(t => t.kind === 'date' || t.kind === 'recurrence')
  if (r.dueDate && dateTok) return { date: r.dueDate, rest: s }
  return { date: null, rest: s }
}

/** A short title for long text: the first sentence (or a cut), with the full text returned for the notes. */
function shortTitle(text: string, n: number): { title: string; more: string } {
  if (text.length <= n) return { title: text, more: '' }
  const first = text.split(/(?<=[.!?])\s+/)[0]
  const title = first.length <= n ? first.replace(/[.]$/, '') : cap(text, n)
  return { title, more: text }
}

const URGENT = /\b(quiz|test|exam|midterm|final|assessment|deadline|competition|presentation)\b|sınav|اختبار|امتحان/i

// ---------------------------------------------------------------- planner layout (label column + one column per lesson)
type Label = 'header' | 'subject' | 'topic' | 'page' | 'standard' | 'outcome' | 'hwdue' | 'homework' | 'projdue' | 'project' | 'notes'
const LABELS: [RegExp, Label][] = [
  [/^details?\b/i, 'header'],
  [/^(subject|course|class)\b/i, 'subject'],
  [/^(lesson\s*\/\s*topic|topic|lesson|unit|title|skill|content)\b/i, 'topic'],
  [/^(page|pages|p\.)\b/i, 'page'],
  [/^(standard|curriculum)/i, 'standard'],
  [/^(learning\s+outcomes?|objectives?|outcomes?|students\s+will)/i, 'outcome'],
  [/^(homework|hw|assignment)\s*(\/\s*assignment\s*)?due|^due\s*date/i, 'hwdue'],
  [/^(homework|hw|assignment|task)\b/i, 'homework'],
  [/^project\s*due/i, 'projdue'],
  [/^projects?\b/i, 'project'],
  [/^notes?\b/i, 'notes'],
]
export const labelOf = (s: string): Label | null => { for (const [re, l] of LABELS) if (re.test(s)) return l; return null }

function looksLikePlanner(rows: string[][]): number {
  // Returns the label column, or -1.
  const counts = new Map<number, { subject: number; work: number; total: number }>()
  for (const r of rows) {
    const i = r.findIndex(c => !!c)
    if (i < 0) continue
    const l = labelOf(r[i]); if (!l) continue
    const c = counts.get(i) ?? { subject: 0, work: 0, total: 0 }
    c.total++; if (l === 'subject') c.subject++; if (l === 'homework' || l === 'topic') c.work++
    counts.set(i, c)
  }
  let best = -1, bestTotal = 0
  for (const [i, c] of counts) if (c.subject >= 1 && c.work >= 1 && c.total >= 3 && c.total > bestTotal) { best = i; bestTotal = c.total }
  return best
}

function plannerItems(rows: string[][], col: number, ctx: ImportCtx, order: 'DMY' | 'MDY', notices: string[]): { items: ImportItem[]; leftover: string[] } {
  const items: ImportItem[] = []
  const leftover: string[] = []
  const empty: string[] = []
  let lessonNames: Record<number, string> = {}
  type Block = Partial<Record<Label, string[]>>
  let block: Block | null = null
  const blocks: Block[] = []
  for (const r of rows) {
    const first = r.findIndex(c => !!c)
    if (first < 0) continue
    const l = first === col ? labelOf(r[col]) : null
    const values = r.slice(col + 1)
    if (l === 'header') { lessonNames = {}; values.forEach((v, i) => { if (v) lessonNames[i] = v }); continue }
    if (l === 'subject') { block = { subject: values }; blocks.push(block); continue }
    if (l && block) { if (!block[l]) block[l] = values; continue }
    // Text outside the label rows: titles and general notes. Keep it.
    const line = r.filter(Boolean).join(' · ')
    if (line) leftover.push(line)
  }
  for (const b of blocks) {
    const subjects = (b.subject ?? []).filter(Boolean)
    if (!subjects.length) continue
    // Most common subject value names the group ("Turkish | GA" → "Turkish GA").
    const freq = new Map<string, number>(); subjects.forEach(s => freq.set(s, (freq.get(s) ?? 0) + 1))
    const group = groupName([...freq.entries()].sort((a, b) => b[1] - a[1])[0][0])
    const width = Math.max(...(['subject', 'topic', 'homework', 'hwdue', 'project', 'notes', 'page'] as Label[]).map(k => b[k]?.length ?? 0))
    const at = (k: Label, i: number) => clean(b[k]?.[i] ?? '')
    let added = 0
    let lastHw = '', lastProject = ''
    for (let i = 0; i < width; i++) {
      const topic = at('topic', i), page = at('page', i), outcome = at('outcome', i)
      const hw = at('homework', i), hwDue = at('hwdue', i), project = at('project', i), projDue = at('projdue', i), note = at('notes', i)
      const lessonLabel = lessonNames[i] && /\d/.test(lessonNames[i]) ? lessonNames[i] : `Lesson ${i + 1}`
      let lessonKey: string | null = null
      if (!isBlank(topic)) {
        lessonKey = mkKey()
        const named = `${lessonLabel}: ${topic.replace(/^(lesson|lecture|session)\s*\d+(?![.\d])\s*[:.\-–]\s*/i, '')}`
        const pages = page && /^[\d\s,.\-–]+$/.test(page) && /\d/.test(page) ? `, pages ${page.replace(/\.0$/, '')}` : ''
        const notes = [page && !isBlank(page) && !pages ? `Pages: ${page}` : '', outcome && !isBlank(outcome) ? cap(outcome, 600) : ''].filter(Boolean).join('\n')
        items.push({ key: lessonKey, title: cap(named + pages, 160), notes, dueDate: null, priority: URGENT.test(topic) ? 2 : 4, group, section: 'Lessons', kind: 'lesson', parentKey: null })
        added++
      }
      if (!isBlank(hw) && !/^no\b/i.test(hw)) {
        const { date } = findDate(hwDue, ctx, order)
        const sig = hw + '|' + (date ?? (isBlank(hwDue) ? '' : hwDue))
        if (sig !== lastHw) {
          const due = !date && hwDue && !isBlank(hwDue) ? `Due: ${hwDue}` : ''
          const forLesson = !isBlank(topic) ? `For ${lessonLabel.toLowerCase()}: ${cap(topic, 120)}` : ''
          const { title: hwTitle, more } = shortTitle(hw, 140)
          items.push({ key: mkKey(), title: `Homework: ${hwTitle}`, notes: [more, due, forLesson].filter(Boolean).join('\n'), dueDate: date, priority: URGENT.test(hw) ? 2 : 3, group, section: 'Homework', kind: 'homework', parentKey: null })
          added++
        }
        lastHw = sig
      }
      if (!isBlank(project) && !/^no\s+project/i.test(project) && project !== lastProject) {
        const { date } = findDate(projDue, ctx, order)
        items.push({ key: mkKey(), title: cap(`Project: ${project}`, 200), notes: projDue && !isBlank(projDue) ? `Due: ${projDue}` : '', dueDate: date, priority: 2, group, section: 'Projects', kind: 'project', parentKey: null })
        lastProject = project; added++
      }
      if (!isBlank(note)) {
        const { date } = findDate(note, ctx, order)
        if (date && note.length < 160) { items.push({ key: mkKey(), title: cap(note, 200), notes: '', dueDate: date, priority: 2, group, section: 'Deadlines', kind: 'deadline', parentKey: null }); added++ }
        else if (!leftover.includes(`${group}: ${note}`)) leftover.push(`${group}: ${note}`)
      }
    }
    if (!added) empty.push(group)
  }
  if (empty.length) notices.push(`Nothing written for: ${[...new Set(empty)].join(', ')}.`)
  return { items, leftover }
}

// ---------------------------------------------------------------- simple tables (a header row with "task", "due", ...)
const COLS: [RegExp, 'title' | 'due' | 'priority' | 'group' | 'notes'][] = [
  [/^(task|tasks|title|name|item|to.?do|activity|assignment|homework)$/i, 'title'],
  [/^(due|due date|deadline|date|when|by)$/i, 'due'],
  [/^(priority|prio|importance)$/i, 'priority'],
  [/^(project|subject|course|class|category|list|group)$/i, 'group'],
  [/^(notes?|description|details|comments?)$/i, 'notes'],
]
function tableItems(rows: string[][], ctx: ImportCtx, order: 'DMY' | 'MDY'): ImportItem[] | null {
  const hi = rows.findIndex(r => r.filter(Boolean).length >= 2)
  if (hi < 0) return null
  const map: Partial<Record<'title' | 'due' | 'priority' | 'group' | 'notes', number>> = {}
  rows[hi].forEach((h, i) => { for (const [re, k] of COLS) if (re.test(h.trim()) && map[k] == null) map[k] = i })
  if (map.title == null || Object.keys(map).length < 2) return null
  const fallback = baseName(ctx.fileName)
  const out: ImportItem[] = []
  for (const r of rows.slice(hi + 1)) {
    const title = r[map.title] ?? ''
    if (isBlank(title)) continue
    const date = map.due != null ? findDate(r[map.due] ?? '', ctx, order).date : null
    const pr = map.priority != null ? (r[map.priority] ?? '') : ''
    const priority: Priority = /^(p?1|high|urgent|important)/i.test(pr) ? 1 : /^(p?2|medium|med)/i.test(pr) ? 2 : /^(p?3|low)/i.test(pr) ? 3 : 4
    out.push({ key: mkKey(), title: cap(title, 200), notes: map.notes != null ? cap(r[map.notes] ?? '', 1000) : '', dueDate: date, priority, group: map.group != null && r[map.group] ? groupName(r[map.group]) : fallback, section: null, kind: 'task', parentKey: null })
  }
  return out.length ? out : null
}

// ---------------------------------------------------------------- free text (lists, headings, dated lines)
export interface TextLine { text: string; indent: number }
const BULLET = /^\s*(?:[-*•▪◦●○■□☐☑✓✔➢➤►▶→]|\[\s?[xX ]?\]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s+/
const ACTION = /^(read|write|finish|complete|submit|study|revise|review|prepare|practi[cs]e|memori[sz]e|solve|answer|do|make|bring|buy|pay|call|email|send|book|plan|clean|watch|learn|draw|create|research|print|sign|return|upload|attend|meet|check|fix|update|organi[sz]e|pack|order|renew|register|apply|start|ask|remember|don'?t forget)\b/i
const isHeadingLike = (t: string) => {
  const words = t.split(/\s+/).length
  if (words > 9 || t.length > 70 || /[.!?]$/.test(t)) return false
  const letters = t.replace(/[^A-Za-z]/g, '')
  return /[:：]$/.test(t) || (letters.length >= 3 && letters === letters.toUpperCase()) || /^(week|day|monday|tuesday|wednesday|thursday|friday|saturday|sunday|chapter|unit|section|part|module)\b/i.test(t)
}

export function textItems(lines: TextLine[], ctx: ImportCtx, order: 'DMY' | 'MDY'): { items: ImportItem[]; leftover: string[] } {
  const items: ImportItem[] = []
  const leftover: string[] = []
  const fallback = baseName(ctx.fileName)
  let group = fallback
  let headingDate: string | null = null
  const stack: { indent: number; key: string }[] = []
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n].text.replace(/\s+/g, ' ').trim()
    if (!raw || /^\d{1,3}$/.test(raw) || /^page \d+( of \d+)?$/i.test(raw)) continue
    const bullet = BULLET.test(raw)
    const body = raw.replace(BULLET, '').trim()
    let next = ''
    for (let k = n + 1; k < lines.length && !next; k++) next = lines[k].text.trim()
    const shortLead = !bullet && raw.split(/\s+/).length <= 6 && !/[.!?,;]$/.test(raw) && !ACTION.test(raw) && BULLET.test(next) && !findDate(raw, ctx, order).date
    if (shortLead || (!bullet && isHeadingLike(raw) && (BULLET.test(next) || /[:：]$/.test(raw) || raw.length < 40))) {
      const h = raw.replace(/[:：]\s*$/, '')
      const { date } = findDate(h, ctx, order)
      // "Monday 12/01" style headings date the tasks under them; other headings name a group.
      if (date && h.replace(NUM_DATE, '').replace(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/gi, '').trim().length < 3) headingDate = date
      else { group = groupName(h); headingDate = date }
      stack.length = 0
      leftover.push(raw)
      continue
    }
    const found = findDate(body, ctx, order)
    const dated = !!found.date
    if (!(bullet || dated || ACTION.test(body)) || body.length > 220) { leftover.push(raw); continue }
    // Pull priority and any word dates ("tomorrow", "Friday") out of the title, but never treat # or @ as project/label here.
    const parsed = parseQuickAdd(found.rest.replace(/[#@]/g, ' '), { today: ctx.today, projects: [], labels: [] })
    const title = cap((parsed.title || body).replace(/\s+(by|on|due|before|until|at)$/i, ''), 200)
    while (stack.length && stack[stack.length - 1].indent >= lines[n].indent) stack.pop()
    const parentKey = bullet && stack.length ? stack[stack.length - 1].key : null
    const key = mkKey()
    items.push({ key, title, notes: '', dueDate: found.date ?? parsed.dueDate ?? headingDate, priority: (parsed.priority ?? (URGENT.test(body) ? 2 : 4)) as Priority, group, section: null, kind: 'task', parentKey })
    if (bullet) stack.push({ indent: lines[n].indent, key })
  }
  return { items, leftover }
}

// ---------------------------------------------------------------- entry points
export function organizeGrid(sheets: { name: string; rows: Cell[][] }[], ctx: ImportCtx): ImportResult {
  const notices: string[] = []
  const items: ImportItem[] = []
  const leftover: string[] = []
  let method: ImportResult['method'] = 'empty'
  const all = sheets.map(s => ({ name: s.name, rows: s.rows.map(r => r.map(clean)) }))
  const order = detectDateOrder(all.flatMap(s => s.rows.flat()), ctx.dateFormat)
  for (const s of all) {
    const rows = s.rows.filter(r => r.some(Boolean))
    if (!rows.length) continue
    const col = looksLikePlanner(rows)
    if (col >= 0) { const r = plannerItems(rows, col, ctx, order, notices); items.push(...r.items); leftover.push(...r.leftover); method = 'planner'; continue }
    const t = tableItems(rows, { ...ctx, fileName: sheets.length > 1 ? s.name : ctx.fileName }, order)
    if (t) { items.push(...t); if (method !== 'planner') method = 'table'; continue }
    const r = textItems(rows.map(r => ({ text: r.filter(Boolean).join(' '), indent: 0 })), ctx, order)
    items.push(...r.items); leftover.push(...r.leftover); if (method === 'empty' && r.items.length) method = 'list'
  }
  if (!items.length && method !== 'empty') method = 'empty'
  return { items, leftover: leftover.join('\n'), method: items.length ? method : 'empty', notices }
}

export function organizeText(lines: TextLine[], ctx: ImportCtx, grid?: Cell[][]): ImportResult {
  if (grid && grid.length) {
    const g = organizeGrid([{ name: ctx.fileName, rows: grid }], ctx)
    if (g.method === 'planner' || g.method === 'table') return g
  }
  const order = detectDateOrder(lines.map(l => l.text), ctx.dateFormat)
  const r = textItems(lines, ctx, order)
  return { items: r.items, leftover: r.leftover.join('\n'), method: r.items.length ? 'list' : 'empty', notices: [] }
}

/** Plain text files: keep indentation so nested bullets become subtasks. */
export function linesFromPlainText(text: string): TextLine[] {
  return text.replace(/\r\n?/g, '\n').split('\n').map(l => ({ text: l, indent: (l.match(/^[ \t]*/)?.[0] ?? '').replace(/\t/g, '    ').length }))
}

/** CSV with quoted fields. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false
  const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ','
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch }
    else if (ch === '"') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (ch !== '\r') cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

