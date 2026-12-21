import { getState } from './store'
import { pushNotification } from './actions'
import { zonedToEpoch, todayIn, addDays, formatTime } from './dates'
import { occurrencesBetween } from './recur'
import { isScheduled } from './selectors'

/**
 * Free reminder engine: runs in the open app (tab or installed PWA) and uses the browser Notification API.
 * Honest limitation: without a paid/self-hosted push server, reminders cannot fire while every DAYFLOW tab is closed.
 * Reminders missed while closed are delivered to the in-app inbox the next time the app opens (within 24 h).
 */
export function notificationSupport(): { supported: boolean; permission: NotificationPermission | 'unsupported'; note: string } {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    return { supported: false, permission: 'unsupported', note: ios ? 'On iPhone/iPad, notifications require iOS 16.4+ and adding DAYFLOW to the Home Screen (Share → Add to Home Screen).' : 'This browser does not support notifications. Reminders will appear inside DAYFLOW only.' }
  }
  return { supported: true, permission: Notification.permission, note: 'Reminders fire while DAYFLOW is open in a tab or as an installed app. Browsers do not allow free web apps to wake up when fully closed.' }
}
export async function requestPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported'
  try { return await Notification.requestPermission() } catch { return Notification.permission }
}
async function systemNotify(title: string, body: string, tag: string) {
  const s = getState()
  if (!s.prefs.notify.browser || !('Notification' in window) || Notification.permission !== 'granted') return
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) await reg.showNotification(title, { body, tag, icon: import.meta.env.BASE_URL + 'icon.svg', badge: import.meta.env.BASE_URL + 'icon.svg' })
    else new Notification(title, { body, tag, icon: import.meta.env.BASE_URL + 'icon.svg' })
  } catch { /* some browsers throw when not focused — the in-app notice still exists */ }
}
const firedKey = () => `dayflow:${getState().userId}:fired`
function loadFired(): Record<string, number> { try { return JSON.parse(localStorage.getItem(firedKey()) ?? '{}') } catch { return {} } }

export function tick(now = Date.now()) {
  const s = getState(); if (!s.userId) return
  const tz = s.prefs.timezone, fired = loadFired(), today = todayIn(tz)
  const due: { key: string; at: number; title: string; body: string; kind: 'task' | 'event' | 'habit'; refId: string }[] = []
  const consider = (key: string, at: number, title: string, body: string, kind: 'task' | 'event' | 'habit', refId: string) => {
    if (at <= now && at > now - 24 * 3600e3 && !fired[key]) due.push({ key, at, title, body, kind, refId })
  }
  if (s.prefs.notify.tasks) for (const t of s.data.tasks) {
    if (t.completed || t.archived || !t.reminders.length) continue
    for (const r of t.reminders) {
      let at: number | null = null
      if (r.at) at = Date.parse(r.at)
      else if (t.dueDate) at = zonedToEpoch(t.dueDate, t.dueTime ?? '09:00', tz) - (r.minutesBefore ?? 0) * 60000
      if (at !== null) consider(`t:${t.id}:${r.id}:${r.at ?? t.dueDate + (t.dueTime ?? '')}`, at, t.title, t.dueTime ? `Due ${t.dueDate === today ? 'today' : t.dueDate} at ${formatTime(t.dueTime)}` : 'Task reminder', 'task', t.id)
    }
  }
  if (s.prefs.notify.events) for (const e of s.data.events) {
    if (!e.reminders.length) continue
    for (const d of occurrencesBetween(e.recurrence, e.date, addDays(today, -1), addDays(today, 1))) {
      if (e.exceptions.includes(d)) continue
      for (const r of e.reminders) {
        const at = zonedToEpoch(d, e.allDay ? '09:00' : e.startTime ?? '09:00', e.tz || tz) - (r.minutesBefore ?? 0) * 60000
        consider(`e:${e.id}:${r.id}:${d}`, at, e.title, e.allDay ? 'All-day event' : `Starts at ${formatTime(e.startTime ?? '09:00')}`, 'event', e.id)
      }
    }
  }
  if (s.prefs.notify.habits) for (const h of s.data.habits) {
    if (!h.reminderTime || h.paused || h.archived || !isScheduled(h, today)) continue
    if (s.data.habitLogs.some(l => l.habitId === h.id && l.date === today)) continue
    consider(`h:${h.id}:${today}`, zonedToEpoch(today, h.reminderTime, tz), h.name, 'Habit reminder', 'habit', h.id)
  }
  if (!due.length) return
  for (const d of due) {
    fired[d.key] = now
    const missed = now - d.at > 5 * 60000
    pushNotification({ title: (missed ? 'Missed: ' : '') + d.title, body: d.body, kind: d.kind, refId: d.refId })
    if (!missed) systemNotify(d.title, d.body, d.key)
  }
  for (const k of Object.keys(fired)) if (fired[k] < now - 3 * 86400e3) delete fired[k]
  try { localStorage.setItem(firedKey(), JSON.stringify(fired)) } catch { /* storage unavailable: reminders may repeat this visit */ }
}
export function startReminders() { tick(); const iv = setInterval(() => tick(), 20000); const vis = () => tick(); document.addEventListener('visibilitychange', vis); return () => { clearInterval(iv); document.removeEventListener('visibilitychange', vis) } }
