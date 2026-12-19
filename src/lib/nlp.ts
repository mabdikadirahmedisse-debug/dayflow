import { Priority, Recurrence } from './types'
import { addDays, addMonths, fmtYMD, isValidYMD, parseYMD, pad, weekday, nowTimeIn } from './dates'
import { stepOnce } from './recur'

export interface ParseToken { kind: 'date' | 'time' | 'priority' | 'project' | 'label' | 'recurrence' | 'duration'; text: string }
export interface ParseResult {
  title: string
  dueDate: string | null; dueTime: string | null; durationMin: number | null
  priority: Priority | null
  projectName: string | null; projectId: string | null
  labelNames: string[]; labelIds: string[]; newLabels: string[]
  recurrence: Recurrence | null
  tokens: ParseToken[]
  uncertain: string[] // human-readable reasons the user should review
}
export interface ParseCtx { today: string; nowTime?: string; projects: { id: string; name: string }[]; labels: { id: string; name: string }[] }

const WD: Record<string, number> = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 }
const WD_RE = 'sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?'
const MON: Record<string, number> = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 }
const MON_RE = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const NUMW: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, other: 2 }
const norm = (s: string) => s.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
const B = '(?<![\\w#@])', E = '(?![\\w])'

function nextWeekday(today: string, wd: number, inclusive: boolean) {
  let d = inclusive ? today : addDays(today, 1)
  while (weekday(d) !== wd) d = addDays(d, 1)
  return d
}
function to24(h: number, m: number, ap?: string) {
  if (ap) { ap = ap.toLowerCase(); if (h === 12) h = 0; if (ap.startsWith('p')) h += 12 }
  return `${pad(h)}:${pad(m)}`
}

export function parseQuickAdd(input: string, ctx: ParseCtx): ParseResult {
  let s = ' ' + input.replace(/\s+/g, ' ') + ' '
  const r: ParseResult = { title: '', dueDate: null, dueTime: null, durationMin: null, priority: null, projectName: null, projectId: null, labelNames: [], labelIds: [], newLabels: [], recurrence: null, tokens: [], uncertain: [] }
  const take = (re: RegExp, kind: ParseToken['kind'], fn: (m: RegExpExecArray) => boolean | void) => {
    const m = re.exec(s); if (!m) return false
    if (fn(m) === false) return false
    r.tokens.push({ kind, text: m[0].trim() }); s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return true
  }
  const { today } = ctx

  // Priority: p1..p4 or !1..!4
  take(new RegExp(`${B}(?:p|!)([1-4])${E}`, 'i'), 'priority', m => { r.priority = Number(m[1]) as Priority })

  // Project: #Name, #multi_word, #"Quoted name"
  take(/(?:^|\s)#(?:"([^"]+)"|([^\s#@]+))/, 'project', m => {
    const raw = (m[1] ?? m[2]).trim(); r.projectName = raw
    const p = ctx.projects.find(p => norm(p.name) === norm(raw)) ?? ctx.projects.find(p => norm(p.name).startsWith(norm(raw)))
    if (p) { r.projectId = p.id; r.projectName = p.name } else r.uncertain.push(`No project named “${raw}” — it will be created.`)
  })
  // Labels: @name (repeatable)
  while (take(/(?:^|\s)@([^\s#@]+)/, 'label', m => {
    const raw = m[1]; const l = ctx.labels.find(l => norm(l.name) === norm(raw))
    if (l) { if (!r.labelIds.includes(l.id)) { r.labelIds.push(l.id); r.labelNames.push(l.name) } }
    else if (!r.newLabels.includes(raw)) { r.newLabels.push(raw); r.labelNames.push(raw) }
  })) { /* consume all */ }

  // Duration: "for 30m", "for 1h", "for 90 minutes", "for 1.5 hours"
  take(new RegExp(`${B}for (\\d+(?:\\.\\d+)?) ?(m|min|mins|minutes?|h|hr|hrs|hours?)${E}`, 'i'), 'duration', m => {
    const n = parseFloat(m[1]); r.durationMin = Math.round(m[2].toLowerCase().startsWith('h') ? n * 60 : n)
  })

  // Recurrence
  const every = `${B}every(!)?\\s+`
  let rec: Recurrence | null = null
  const recPatterns: [RegExp, (m: RegExpExecArray) => Recurrence][] = [
    [new RegExp(`${every}weekday${E}s?`, 'i'), m => ({ freq: 'week', interval: 1, byWeekday: [1, 2, 3, 4, 5], afterCompletion: !!m[1] })],
    [new RegExp(`${every}weekend${E}s?`, 'i'), m => ({ freq: 'week', interval: 1, byWeekday: [6, 0], afterCompletion: !!m[1] })],
    [new RegExp(`${every}(?:(\\d+|other|two|three|four)\\s+)?weeks?\\s+on\\s+((?:(?:${WD_RE})(?:,\\s*|\\s+and\\s+|\\s+|$))+)`, 'i'), m => ({ freq: 'week', interval: m[2] ? (NUMW[m[2].toLowerCase()] ?? Number(m[2])) : 1, byWeekday: parseWds(m[3]), afterCompletion: !!m[1] })],
    [new RegExp(`${every}(other\\s+)?((?:(?:${WD_RE})${E}(?:,\\s*|\\s+and\\s+|\\s*&\\s*)?)+)`, 'i'), m => ({ freq: 'week', interval: m[2] ? 2 : 1, byWeekday: parseWds(m[3]), afterCompletion: !!m[1] })],
    [new RegExp(`${every}month\\s+on\\s+the\\s+(\\d{1,2}|last)(?:st|nd|rd|th)?(?:\\s+day)?${E}`, 'i'), m => ({ freq: 'month', interval: 1, monthDay: m[2].toLowerCase() === 'last' ? -1 : Number(m[2]), afterCompletion: !!m[1] })],
    [new RegExp(`${every}(\\d{1,2})(?:st|nd|rd|th)${E}`, 'i'), m => ({ freq: 'month', interval: 1, monthDay: Number(m[2]), afterCompletion: !!m[1] })],
    [new RegExp(`${every}(?:(\\d+|other|two|three|four|five|six|ten)\\s+)?(day|week|month|year)s?${E}`, 'i'), m => ({ freq: m[3].toLowerCase() as Recurrence['freq'], interval: m[2] ? (NUMW[m[2].toLowerCase()] ?? Number(m[2])) : 1, afterCompletion: !!m[1] })],
    [new RegExp(`${B}(daily|weekly|monthly|yearly|annually|biweekly|fortnightly)${E}`, 'i'), m => {
      const w = m[1].toLowerCase()
      if (w === 'daily') return { freq: 'day', interval: 1 }
      if (w === 'weekly') return { freq: 'week', interval: 1 }
      if (w === 'biweekly' || w === 'fortnightly') return { freq: 'week', interval: 2 }
      if (w === 'monthly') return { freq: 'month', interval: 1 }
      return { freq: 'year', interval: 1 }
    }],
  ]
  for (const [re, mk] of recPatterns) if (take(re, 'recurrence', m => { rec = mk(m); if (rec.interval < 1 || rec.interval > 365) return false })) break
  r.recurrence = rec
  // "until <date>" handled after date parsing below via a dedicated pattern
  let untilRaw: string | null = null
  if (rec) take(/\suntil\s+([^\s]+(?:\s+\d{1,2}(?:st|nd|rd|th)?)?(?:,?\s*\d{4})?)/i, 'recurrence', m => { untilRaw = m[1] })

  // Time
  const setTime = (t: string) => { r.dueTime = t }
  take(new RegExp(`${B}(?:at\\s+|@\\s*)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)${E}`, 'i'), 'time', m => {
    const h = Number(m[1]), mi = Number(m[2] ?? 0); if (h < 1 || h > 12 || mi > 59) return false; setTime(to24(h, mi, m[3]))
  }) ||
  take(new RegExp(`${B}(?:at\\s+)?([01]?\\d|2[0-3]):([0-5]\\d)${E}`, 'i'), 'time', m => { setTime(`${pad(Number(m[1]))}:${m[2]}`) }) ||
  take(new RegExp(`${B}(noon|midday|midnight)${E}`, 'i'), 'time', m => { setTime(m[1].toLowerCase() === 'midnight' ? '00:00' : '12:00') }) ||
  take(new RegExp(`${B}at\\s+(\\d{1,2})${E}`, 'i'), 'time', m => {
    const h = Number(m[1]); if (h > 23) return false
    const hh = h >= 1 && h <= 7 ? h + 12 : h
    setTime(`${pad(hh)}:00`); r.uncertain.push(`“${m[0].trim()}” has no AM/PM — interpreted as ${hh > 12 ? (hh - 12) + ' PM' : h + (h === 12 ? ' PM' : ' AM')}.`)
  })

  // Dates
  const setDate = (d: string) => { r.dueDate = d }
  const dateRules: [RegExp, (m: RegExpExecArray) => boolean | void][] = [
    [new RegExp(`${B}(\\d{4})-(\\d{2})-(\\d{2})${E}`), m => { const d = `${m[1]}-${m[2]}-${m[3]}`; if (!isValidYMD(d)) return false; setDate(d) }],
    [new RegExp(`${B}(today|tod)${E}`, 'i'), () => setDate(today)],
    [new RegExp(`${B}tonight${E}`, 'i'), () => { setDate(today); if (!r.dueTime) r.dueTime = '20:00' }],
    [new RegExp(`${B}(tomorrow|tmrw|tmr|tom)${E}`, 'i'), () => setDate(addDays(today, 1))],
    [new RegExp(`${B}(?:day after tomorrow)${E}`, 'i'), () => setDate(addDays(today, 2))],
    [new RegExp(`${B}in\\s+(\\d+|a|an|one|two|three|four|five|six|seven|ten)\\s+(minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)${E}`, 'i'), m => {
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : (NUMW[m[1].toLowerCase()] ?? 1); const u = m[2].toLowerCase()
      if (u.startsWith('min') || u.startsWith('h')) {
        const [hh, mm] = (ctx.nowTime ?? '09:00').split(':').map(Number); const t = hh * 60 + mm + (u.startsWith('h') ? n * 60 : n)
        setDate(addDays(today, Math.floor(t / 1440))); r.dueTime = `${pad(Math.floor((t % 1440) / 60))}:${pad(t % 60)}`
      } else if (u.startsWith('d')) setDate(addDays(today, n))
      else if (u.startsWith('w')) setDate(addDays(today, 7 * n))
      else if (u.startsWith('mo')) setDate(addMonths(today, n))
      else setDate(addMonths(today, 12 * n))
    }],
    [new RegExp(`${B}next\\s+week${E}`, 'i'), () => setDate(nextWeekday(today, 1, false))],
    [new RegExp(`${B}next\\s+month${E}`, 'i'), () => setDate(addMonths(today.slice(0, 8) + '01', 1))],
    [new RegExp(`${B}next\\s+year${E}`, 'i'), () => setDate(`${Number(today.slice(0, 4)) + 1}-01-01`)],
    [new RegExp(`${B}(?:this\\s+)?weekend${E}`, 'i'), () => setDate(nextWeekday(today, 6, true))],
    [new RegExp(`${B}(next|this|on)?\\s*(${WD_RE})${E}`, 'i'), m => {
      const wd = WD[m[2].toLowerCase()]; const q = (m[1] ?? '').toLowerCase()
      let d = nextWeekday(today, wd, false)
      if (q === 'next' && weekday(today) !== 0 && d < nextWeekday(today, 1, false) && wd !== 0) d = addDays(d, 7)
      setDate(d)
    }],
    [new RegExp(`${B}(?:on\\s+)?(${MON_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?${E}`, 'i'), m => monthDay(MON[m[1].toLowerCase().slice(0, 3)] ?? MON[m[1].toLowerCase()], Number(m[2]), m[3])],
    [new RegExp(`${B}(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MON_RE})\\.?(?:,?\\s*(\\d{4}))?${E}`, 'i'), m => monthDay(MON[m[2].toLowerCase().slice(0, 3)] ?? MON[m[2].toLowerCase()], Number(m[1]), m[3])],
    [new RegExp(`${B}(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?${E}`), m => {
      const a = Number(m[1]), b = Number(m[2])
      const ok = monthDay(a, b, m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : undefined)
      if (ok === false) return false
      if (a <= 12 && b <= 12 && a !== b) r.uncertain.push(`“${m[0]}” could be month/day or day/month — read as month/day.`)
    }],
  ]
  function monthDay(mo: number, d: number, y?: string): boolean | void {
    if (!mo || mo > 12 || d < 1 || d > 31) return false
    let yr = y ? Number(y) : Number(today.slice(0, 4))
    let cand = fmtYMD(yr, mo, d); if (!isValidYMD(cand)) return false
    if (!y && cand < today) { yr++; cand = fmtYMD(yr, mo, d); if (!isValidYMD(cand)) return false }
    setDate(cand)
  }
  for (const [re, fn] of dateRules) if (take(re, 'date', fn)) break

  if (untilRaw && r.recurrence) {
    const sub = parseQuickAdd(String(untilRaw), { ...ctx, projects: [], labels: [] })
    if (sub.dueDate) (r.recurrence as Recurrence).until = sub.dueDate
    else r.uncertain.push(`Couldn't understand the end date “${untilRaw}”.`)
  }
  // Recurring with no explicit date: start at the first matching occurrence from today.
  if (r.recurrence && !r.dueDate) {
    const rc = r.recurrence as Recurrence
    if (rc.freq === 'week' && rc.byWeekday?.length) r.dueDate = rc.byWeekday.includes(weekday(today)) && !(r.dueTime && ctx.nowTime && r.dueTime <= ctx.nowTime) ? today : stepOnce({ ...rc, interval: 1 }, today) ?? today
    else if (rc.freq === 'month' && rc.monthDay) {
      const [y, m] = parseYMD(today); const thisMonth = addMonths(fmtYMD(y, m, 1), 0, rc.monthDay)
      r.dueDate = thisMonth >= today ? thisMonth : addMonths(fmtYMD(y, m, 1), 1, rc.monthDay)
    } else r.dueDate = today
  }
  // Time with no date -> today, or tomorrow if that time already passed.
  if (r.dueTime && !r.dueDate) r.dueDate = ctx.nowTime && r.dueTime <= ctx.nowTime ? addDays(today, 1) : today

  r.title = s.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '').trim()
  if (!r.title) { r.title = input.trim(); if (r.tokens.length) r.uncertain.push('Everything looked like a date or setting, so the full text is used as the title.') }
  return r
}

function parseWds(s: string): number[] {
  const out: number[] = []
  for (const w of s.toLowerCase().split(/[^a-z]+/)) if (w in WD && !out.includes(WD[w])) out.push(WD[w])
  return out
}

export const parseNow = (tz: string) => nowTimeIn(tz)
