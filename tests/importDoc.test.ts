import { describe, it, expect } from 'vitest'
import { organizeGrid, organizeText, linesFromPlainText, parseCsv, findDate, detectDateOrder, type ImportCtx } from '../src/lib/importDoc'
import { layoutFromPdfItems, fixRtl, type PdfItem } from '../src/lib/readDoc'

const ctx: ImportCtx = { today: '2026-12-22', dateFormat: 'MDY', fileName: 'Week plan.xlsx' }
const show = (items: { group: string; section: string | null; dueDate: string | null; title: string }[]) => items.map(i => `${i.group} | ${i.section} | ${i.dueDate} | ${i.title}`)

// A made-up weekly planner in the common school layout: a label column, then one column per lesson.
const planner = [
  ['SAMPLE SCHOOL', null, null],
  ['WEEKLY PLANNER | WEEK 3', null, null],
  ['Details', 'Lesson 1', 'Lesson 2'],
  ['Subject', 'Math', 'Math'],
  ['Lesson / Topic', 'Lesson 1: 5-2 Linear equations', 'Lesson 5.3: Graphs'],
  ['page number', '210-212', '213-215'],
  ['Learning Outcomes / Students will be able to ____', 'Solve one-step equations', 'Draw a line from a table'],
  ['Homework / Assignment', 'page 212 Q1-10', '-'],
  ['Homework Due Date', '23/12/2026', '-'],
  ['Project', '', ''],
  ['Project Due Date', '', ''],
  ['Notes:', 'Science fair deadline Feb.2', ''],
  ['Subject', 'Geography', 'Geography'],
  ['Lesson / Topic', '', ''],
  ['Homework / Assignment', '', ''],
  ['Subject', 'Arabic | A1', 'Arabic | A1'],
  ['Lesson / Topic', 'استماع: كم ساعة تعمل', 'اختبار قصير'],
  ['Homework / Assignment', 'حل التدريبات', ''],
  ['Homework Due Date', 'الأسبوع القادم', ''],
  ['Subject', 'Art', 'Art'],
  ['Lesson / Topic', 'Poster design\n-\nColour', 'Poster design'],
  ['Project', 'Culture poster', 'Culture poster'],
  ['Project Due Date', '01/11/2027 – 01/15/2027', ''],
]

describe('weekly planner', () => {
  const r = organizeGrid([{ name: 'Sheet1', rows: planner }], ctx)
  it('turns each subject into a group with lessons, homework, projects and deadlines', () => {
    expect(r.method).toBe('planner')
    expect(show(r.items)).toEqual([
      'Math | Lessons | null | Lesson 1: 5-2 Linear equations, pages 210-212',
      'Math | Homework | 2026-12-23 | Homework: page 212 Q1-10',
      'Math | Deadlines | 2027-02-02 | Science fair deadline Feb.2',
      'Math | Lessons | null | Lesson 2: Lesson 5.3: Graphs, pages 213-215',
      'Arabic A1 | Lessons | null | Lesson 1: استماع: كم ساعة تعمل',
      'Arabic A1 | Homework | 2026-12-28 | Homework: حل التدريبات',
      'Arabic A1 | Lessons | null | Lesson 2: اختبار قصير',
      'Art | Lessons | null | Lesson 1: Poster design / Colour',
      'Art | Projects | 2027-01-11 | Project: Culture poster',
      'Art | Lessons | null | Lesson 2: Poster design',
    ])
  })
  it('keeps learning outcomes in the notes and marks quizzes as important', () => {
    expect(r.items[0].notes).toContain('Solve one-step equations')
    expect(r.items.find(i => i.title.includes('اختبار'))!.priority).toBe(2)
  })
  it('reports empty subjects and keeps the title text', () => {
    expect(r.notices.join(' ')).toContain('Geography')
    expect(r.leftover).toContain('WEEKLY PLANNER')
  })
})

describe('dates', () => {
  it('reads day-first and month-first dates from the unambiguous ones', () => {
    expect(detectDateOrder(['22/12/2026', '01/02/2027'], 'MDY')).toBe('DMY')
    expect(detectDateOrder(['12/22/2026'], 'DMY')).toBe('MDY')
    expect(findDate('01/11/2027 – 01/15/2027', ctx, 'DMY').date).toBe('2027-01-11')
    expect(findDate('2026-12-28 00:00:00', ctx, 'DMY').date).toBe('2026-12-28')
    expect(findDate('Next Monday', ctx, 'DMY').date).toBe('2026-12-28')
    expect(findDate('next biology session', ctx, 'DMY').date).toBeNull()
    expect(findDate('-', ctx, 'DMY').date).toBeNull()
  })
})

describe('lists and text', () => {
  it('uses headings as groups, bullets as tasks and indentation as subtasks', () => {
    const text = 'My week\n\nMATH:\n- Finish worksheet 3 by Friday\n- Study for quiz 2026-12-29 p1\n    - Review chapter 7\n\nShopping\n- Buy notebook\n- Pay school trip 15/01/2027\n\nThis paragraph is information, not a task.'
    const r = organizeText(linesFromPlainText(text), { ...ctx, fileName: 'notes.txt' })
    expect(r.items.map(i => `${i.group} | ${i.dueDate} | ${i.priority} | ${i.parentKey ? '↳ ' : ''}${i.title}`)).toEqual([
      'MATH | 2026-12-25 | 4 | Finish worksheet 3',
      'MATH | 2026-12-29 | 1 | Study for quiz',
      'MATH | null | 4 | ↳ Review chapter 7',
      'Shopping | null | 4 | Buy notebook',
      'Shopping | 2027-01-15 | 4 | Pay school trip',
    ])
    expect(r.leftover).toContain('This paragraph is information')
  })
  it('reads simple tables with a header row', () => {
    const rows = parseCsv('Task,Due date,Priority,Project\nEssay draft,2027-01-05,High,English\n"Lab report, part 2",01/08/2027,low,Science\n')
    const r = organizeGrid([{ name: 'todo.csv', rows }], ctx)
    expect(r.method).toBe('table')
    expect(r.items.map(i => `${i.group} | ${i.dueDate} | ${i.priority} | ${i.title}`)).toEqual(['English | 2027-01-05 | 1 | Essay draft', 'Science | 2027-01-08 | 3 | Lab report, part 2'])
  })
  it('finds nothing in plain prose', () => {
    expect(organizeText(linesFromPlainText('Just a sentence about the weather.'), ctx).items).toEqual([])
  })
})

describe('PDF layout', () => {
  const at = (s: string, x: number, y: number, dir = 'ltr'): PdfItem => ({ s, x, y, w: s.length * 5, h: 9, dir })
  it('rebuilds a planner table, including text that wraps onto a second line', () => {
    const page = [
      at('Subject', 10, 700), at('Science', 100, 700), at('Science', 200, 700),
      at('Lesson / Topic', 10, 680), at('Cells and', 100, 680), at('Plant', 200, 680),
      at('tissues', 100, 670), at('structure', 200, 670),
      at('Homework', 10, 650), at('Read p. 40', 100, 650),
      at('Homework Due Date', 10, 630), at('12/28/2026', 100, 630),
      at('Notes', 10, 610),
    ]
    const { grid } = layoutFromPdfItems([page])
    const r = organizeGrid([{ name: 'x', rows: grid }], ctx)
    expect(show(r.items)).toEqual([
      'Science | Lessons | null | Lesson 1: Cells and tissues',
      'Science | Homework | 2026-12-28 | Homework: Read p. 40',
      'Science | Lessons | null | Lesson 2: Plant structure',
    ])
  })
  it('puts right-to-left text drawn one letter at a time back in reading order', () => {
    // "حل 12" drawn left to right as separate glyphs, the way many PDF makers write Arabic.
    const glyphs = [at('1', 100, 500), at('2', 105, 500), at('ﻞ', 115, 500, 'rtl'), at('ﺣ', 120, 500, 'rtl')]
    expect(layoutFromPdfItems([glyphs]).lines[0].text).toBe('حل 12')
  })
  it('reverses Arabic written in visual order with letter shapes', () => {
    expect(fixRtl('ﻞﺣ')).toBe('حل')
    expect(fixRtl('hello')).toBe('hello')
  })
})
