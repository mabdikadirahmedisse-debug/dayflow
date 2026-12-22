// Reads a file on the device and hands its contents to the organizer. Nothing is uploaded.
// The PDF and Excel readers are loaded only when a file is picked, so they don't slow down the app.
import { organizeGrid, organizeText, linesFromPlainText, parseCsv, labelOf, type ImportCtx, type ImportResult, type TextLine, type Cell } from './importDoc'

export interface PdfItem { s: string; x: number; y: number; w: number; h: number; dir?: string }
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/
const LABEL0 = /^(subject|course|lesson|topic|unit|title|skill|page|standard|curriculum|learning|objective|outcome|students|homework|hw|assignment|task|project|notes?|details?)\b/i

/** Arabic/Hebrew text in many PDFs comes out in visual (reversed) order with letter shapes ("presentation forms").
 * When the shapes show the text is reversed, put it back in reading order. */
export function fixRtl(text: string): string {
  if (!/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(text)) return text
  const FINAL = /[\ufe8a\ufe8e\ufe90\ufe94\ufe96\ufe9a\ufe9e\ufea2\ufea6\ufeaa\ufeac\ufeae\ufeb0\ufeb2\ufeb6\ufeba\ufebe\ufec2\ufec6\ufeca\ufece\ufed2\ufed6\ufeda\ufede\ufee2\ufee6\ufeea\ufeee\ufef0\ufef2]/
  const INITIAL = /[\ufe8b\ufe91\ufe97\ufe9b\ufe9f\ufea3\ufea7\ufeb3\ufeb7\ufebb\ufebf\ufec3\ufec7\ufecb\ufecf\ufed3\ufed7\ufedb\ufedf\ufee3\ufee7\ufeeb\ufef3]/
  let reversed = 0, normal = 0
  for (const w of text.split(/\s+/)) {
    if (w.length < 2) continue
    if (FINAL.test(w[0]) || INITIAL.test(w[w.length - 1])) reversed++
    if (INITIAL.test(w[0]) || FINAL.test(w[w.length - 1])) normal++
  }
  let out = text
  if (reversed > normal) {
    out = [...text].reverse().join('')
    // Numbers and Latin words should still read left to right.
    out = out.replace(/[0-9A-Za-z][0-9A-Za-z.,:%/-]*/g, m => [...m].reverse().join(''))
    out = out.replace(/[()[\]{}]/g, c => ({ '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{' } as Record<string, string>)[c])
  }
  return out.normalize('NFKC')
}

/** Rebuilds lines (for lists) and table rows (for planners and tables) from the positions of words on PDF pages. */
export function layoutFromPdfItems(pages: PdfItem[][]): { lines: TextLine[]; grid: string[][] } {
  const lines: TextLine[] = []
  const grid: string[][] = []
  const all = pages.flat().filter(i => i.s.trim())
  if (!all.length) return { lines, grid }
  const charW = Math.max(2, median(all.map(i => i.w / Math.max(1, i.s.length))))
  const minX = Math.min(...all.map(i => i.x))
  // Tables keep the same columns from page to page, so column starts are counted over the whole document.
  const pageRows: PdfItem[][][] = []
  const bucket = charW * 2
  const starts = new Map<number, { x: number; n: number }>()
  let totalRows = 0
  for (const items of pages) {
    const words = items.filter(i => i.s.trim())
    // 1. Group words into visual lines (top to bottom).
    const sorted = [...words].sort((a, b) => b.y - a.y || a.x - b.x)
    const rows: PdfItem[][] = []
    for (const it of sorted) {
      const row = rows[rows.length - 1]
      const tol = Math.max(2, (row?.[0].h ?? it.h) * 0.5)
      if (row && Math.abs(row[0].y - it.y) <= tol) row.push(it); else rows.push([it])
    }
    rows.forEach(r => r.sort((a, b) => a.x - b.x))
    pageRows.push(rows); totalRows += rows.length
    // Column starts: left edges where many lines begin (text in table cells is left-aligned).
    for (const r of rows) {
      let end = -Infinity
      for (const it of r) {
        if (it.x - end > Math.max(4, charW * 0.8)) { const k = Math.round(it.x / bucket); const b = starts.get(k) ?? { x: it.x, n: 0 }; b.n++; b.x = Math.min(b.x, it.x); starts.set(k, b) }
        end = it.x + it.w
      }
    }
  }
  const need = Math.max(3, totalRows * 0.04)
  const anchors: number[] = []
  for (const b of [...starts.values()].filter(b => b.n >= need).sort((a, b) => a.x - b.x)) if (!anchors.length || b.x - anchors[anchors.length - 1] > charW * 4) anchors.push(b.x)
  const colOf = (x: number) => { let k = 0; for (let i = 0; i < anchors.length; i++) if (x >= anchors[i] - charW * 1.5) k = i; return k }
  let plannerLike: boolean | null = null
  let current: string[] | null = null
  for (const rows of pageRows) {
    const join = (its: PdfItem[]) => {
      // Tokens in visual (left-to-right) order, with spaces where there are gaps.
      type Tok = { t: string; rtl: boolean; space: boolean }
      let toks: Tok[] = [], end = -Infinity
      for (const it of its) {
        const gap = it.x - end
        if (toks.length && gap > charW * 0.25) toks.push({ t: ' ', rtl: false, space: true })
        toks.push({ t: fixRtl(it.s.trim()), rtl: it.dir === 'rtl' || RTL.test(it.s), space: false })
        end = it.x + it.w
      }
      // Right-to-left text (Arabic, Hebrew): read it from right to left, but keep numbers and Latin words in order.
      const rtl = toks.filter(t => t.rtl).length, ltr = toks.filter(t => !t.rtl && !t.space && /[0-9A-Za-z]/.test(t.t)).length
      if (rtl && rtl >= ltr) {
        toks = toks.reverse()
        const out: Tok[] = []
        for (let i = 0; i < toks.length;) {
          if (toks[i].rtl) { out.push(toks[i++]); continue }
          let j = i; while (j < toks.length && !toks[j].rtl) j++
          const run = toks.slice(i, j); let a = 0, b = run.length
          while (a < b && run[a].space) a++
          while (b > a && run[b - 1].space) b--
          out.push(...run.slice(0, a), ...run.slice(a, b).reverse(), ...run.slice(b)); i = j
        }
        toks = out
      }
      return toks.map(t => t.t).join('').replace(/\s+/g, ' ').trim().normalize('NFKC')
    }
    const cellRows = rows.map(r => {
      if (anchors.length < 2) return [join(r)]
      const byCol: PdfItem[][] = anchors.map(() => [])
      for (const it of r) byCol[colOf(it.x)].push(it)
      return byCol.map(join)
    })
    rows.forEach((r, i) => lines.push({ text: cellRows[i].filter(Boolean).join(' '), indent: Math.round((r[0].x - minX) / charW) }))
    if (anchors.length < 2) { cellRows.forEach(c => grid.push(c)); continue }
    // 3. In planners a cell's text wraps onto several lines: join continuation lines into the row above.
    if (plannerLike === null) plannerLike = pageRows.flat().filter(r => { const c0 = r.filter(it => colOf(it.x) === 0); return c0.length && labelOf(join(c0)) }).length >= 3
    for (const row of cellRows) {
      let start = !plannerLike || !current
      if (!start && row[0]) {
        const lc = labelOf(current![0]), lr = labelOf(row[0]), lcomb = labelOf(current![0] + ' ' + row[0])
        if (lcomb && lcomb !== lc) start = false // a label that wrapped ("Homework" / "Due Date")
        else if (lr && lr === lc) start = false // a long label's second line
        else if (lr) start = true
      }
      if (start) { current = [...row]; grid.push(current) }
      else row.forEach((v, i) => { if (v) current![i] = current![i] ? current![i] + ' ' + v : v })
    }
  }
  return { lines, grid }
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0 }

export class ReadError extends Error { name = 'ReadError' }

export async function readAndOrganize(file: File, ctx: ImportCtx): Promise<ImportResult & { source: 'pdf' | 'excel' | 'csv' | 'text' }> {
  const name = file.name.toLowerCase()
  if (file.size > 25 * 1024 * 1024) throw new ReadError('That file is larger than 25 MB. Please choose a smaller file.')
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
    pdfjs.GlobalWorkerOptions.workerSrc = worker
    let doc
    try { doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise }
    catch (e) { throw new ReadError(/password/i.test(String(e)) ? 'This PDF is password-protected. Open it, remove the password, and try again.' : 'This PDF could not be opened. It may be damaged.') }
    const pages: PdfItem[][] = []
    for (let p = 1; p <= Math.min(doc.numPages, 60); p++) {
      const page = await doc.getPage(p)
      const tc = await page.getTextContent()
      pages.push(tc.items.flatMap(it => ('str' in it && it.str ? [{ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]), dir: it.dir }] : [])))
    }
    if (!pages.some(p => p.some(i => i.s.trim()))) throw new ReadError('This PDF looks like a scan or photo, so there is no text DAYFLOW can read. If you have the original file (Word, Excel or a PDF made from it), try that instead.')
    const { lines, grid } = layoutFromPdfItems(pages)
    const r = organizeText(lines, ctx, grid)
    if (doc.numPages > 60) r.notices.push('Only the first 60 pages were read.')
    return { ...r, source: 'pdf' }
  }
  if (name.endsWith('.xlsx') || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    const readXlsx = (await import('read-excel-file/browser')).default
    let sheets
    try { sheets = await readXlsx(file) } catch { throw new ReadError('This Excel file could not be read. Save it as .xlsx and try again.') }
    return { ...organizeGrid(sheets.map(s => ({ name: s.sheet, rows: s.data as Cell[][] })), ctx), source: 'excel' }
  }
  if (name.endsWith('.xls')) throw new ReadError('Old Excel files (.xls) are not supported. In Excel or Numbers, save it as .xlsx and try again.')
  const text = await file.text()
  if (name.endsWith('.csv') || name.endsWith('.tsv')) {
    const rows = name.endsWith('.tsv') ? text.split(/\r?\n/).map(l => l.split('\t')) : parseCsv(text)
    return { ...organizeGrid([{ name: file.name, rows }], ctx), source: 'csv' }
  }
  if (/\.(txt|md|markdown)$/.test(name) || file.type.startsWith('text/')) return { ...organizeText(linesFromPlainText(text), ctx), source: 'text' }
  throw new ReadError('DAYFLOW can read PDF, Excel (.xlsx), CSV and text files.')
}
