// Date helpers. "Dates" are YYYY-MM-DD strings in the user's time zone; no Date-object timezone surprises.
export const pad = (n: number) => String(n).padStart(2, '0')
export const fmtYMD = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
export function parseYMD(s: string): [number, number, number] { const [y, m, d] = s.split('-').map(Number); return [y, m, d] }
export const toUTC = (s: string) => { const [y, m, d] = parseYMD(s); return Date.UTC(y, m - 1, d) }
export const fromUTC = (t: number) => { const d = new Date(t); return fmtYMD(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) }
export const addDays = (s: string, n: number) => fromUTC(toUTC(s) + n * 86400000)
export const diffDays = (a: string, b: string) => Math.round((toUTC(a) - toUTC(b)) / 86400000)
export const weekday = (s: string) => new Date(toUTC(s)).getUTCDay()
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
export function addMonths(s: string, n: number, dayOverride?: number) {
  const [y, m, d] = parseYMD(s); const t = (y * 12 + (m - 1)) + n
  const ny = Math.floor(t / 12), nm = (t % 12) + 1, dim = daysInMonth(ny, nm)
  const want = dayOverride === -1 ? dim : Math.min(dayOverride ?? d, dim)
  return fmtYMD(ny, nm, want)
}
export const addYears = (s: string, n: number) => addMonths(s, n * 12)
export const startOfWeek = (s: string, ws: number) => addDays(s, -((weekday(s) - ws + 7) % 7))
export const monthKey = (s: string) => s.slice(0, 7)
export const monthStart = (s: string) => s.slice(0, 7) + '-01'
export const monthEnd = (s: string) => { const [y, m] = parseYMD(s); return fmtYMD(y, m, daysInMonth(y, m)) }
export const isValidYMD = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUTC(toUTC(s)) === s

export function todayIn(tz: string, now = new Date()): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now) }
  catch { return fmtYMD(now.getFullYear(), now.getMonth() + 1, now.getDate()) }
}
export function nowTimeIn(tz: string, now = new Date()): string {
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now) }
  catch { return `${pad(now.getHours())}:${pad(now.getMinutes())}` }
}
/** Offset in minutes of tz at an instant (positive east of UTC). */
function tzOffset(tz: string, t: number): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t))
  const g = (k: string) => Number(p.find(x => x.type === k)!.value)
  return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(t / 1000) * 1000) / 60000
}
/** Wall-clock date+time in tz -> UTC epoch ms. */
export function zonedToEpoch(date: string, time: string | null, tz: string): number {
  const [y, m, d] = parseYMD(date); const [hh, mm] = (time ?? '00:00').split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  try { let t = guess - tzOffset(tz, guess) * 60000; t = guess - tzOffset(tz, t) * 60000; return t } catch { return guess }
}
/** Convert wall-clock in one zone to wall-clock in another. */
export function convertZone(date: string, time: string, from: string, to: string): { date: string; time: string } {
  if (from === to) return { date, time }
  const e = zonedToEpoch(date, time, from)
  try {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: to, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(e))
    const g = (k: string) => p.find(x => x.type === k)!.value
    return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` }
  } catch { return { date, time } }
}
export const addMinutesToTime = (time: string, mins: number): { time: string; dayShift: number } => {
  const [h, m] = time.split(':').map(Number); const t = h * 60 + m + mins
  return { time: `${pad(((Math.floor(t / 60) % 24) + 24) % 24)}:${pad(((t % 60) + 60) % 60)}`, dayShift: Math.floor(t / 1440) }
}
export const timeToMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
export const minToTime = (n: number) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`

export const WD_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export type DateFmt = 'MDY' | 'DMY' | 'YMD'
export function formatDate(s: string, fmt: DateFmt = 'MDY', withYear = true): string {
  const [y, m, d] = parseYMD(s)
  const mon = MONTHS[m - 1].slice(0, 3)
  if (fmt === 'DMY') return `${d} ${mon}${withYear ? ' ' + y : ''}`
  if (fmt === 'YMD') return `${withYear ? y + ' ' : ''}${mon} ${d}`
  return `${mon} ${d}${withYear ? ', ' + y : ''}`
}
export function formatTime(t: string): string { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}` }
export function relativeDay(s: string, today: string, fmt: DateFmt = 'MDY'): string {
  const d = diffDays(s, today)
  if (d === 0) return 'Today'; if (d === 1) return 'Tomorrow'; if (d === -1) return 'Yesterday'
  if (d > 1 && d < 7) return WD_LONG[weekday(s)]
  return formatDate(s, fmt, s.slice(0, 4) !== today.slice(0, 4))
}
export function dateRange(a: string, b: string): string[] { const o: string[] = []; for (let d = a; d <= b; d = addDays(d, 1)) o.push(d); return o }
