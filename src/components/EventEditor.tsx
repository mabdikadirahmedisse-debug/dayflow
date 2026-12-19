import { useState, useMemo } from 'react'
import { Trash2, X } from 'lucide-react'
import { CalEvent, Reminder } from '../lib/types'
import { useData, usePrefs } from '../lib/store'
import { saveEvent, deleteEvent, deleteEventOccurrence, PROJECT_COLORS } from '../lib/actions'
import { useUI, openEvent } from '../lib/ui'
import { useToday } from '../lib/selectors'
import { timeToMin, minToTime } from '../lib/dates'
import { uid } from '../lib/util'
import { Modal, Field, ColorDots, confirmDialog, toast } from './ui'
import { RecurrenceEditor } from './RecurrenceEditor'

const REM = [{ m: 0, l: 'At start' }, { m: 5, l: '5 min before' }, { m: 10, l: '10 min before' }, { m: 30, l: '30 min before' }, { m: 60, l: '1 hour before' }, { m: 1440, l: '1 day before' }]
export const TIMEZONES: string[] = (() => { try { return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone') } catch { return ['UTC'] } })()

export function EventEditorHost() {
  const { eventEdit } = useUI()
  const events = useData('events')
  if (!eventEdit) return null
  return <EventEditor key={eventEdit.id ?? 'new'} existing={eventEdit.id ? events.find(e => e.id === eventEdit.id) : undefined} date={eventEdit.date} time={eventEdit.time} onClose={() => openEvent(null)} />
}
function EventEditor({ existing, date, time, onClose }: { existing?: CalEvent; date?: string; time?: string; onClose: () => void }) {
  const prefs = usePrefs(); const today = useToday()
  const [f, setF] = useState<Partial<CalEvent> & { title: string; date: string }>(() => existing ? { ...existing } : {
    title: '', date: date ?? today, allDay: !time, startTime: time ?? '09:00', endTime: time ? minToTime(Math.min(1439, timeToMin(time) + 60)) : '10:00', endDate: null, location: '', description: '', color: PROJECT_COLORS[0], tz: prefs.timezone, recurrence: null, reminders: [{ id: uid(), minutesBefore: 10 }], exceptions: [] })
  const [err, setErr] = useState<string | null>(null)
  const [showRec, setShowRec] = useState(!!existing?.recurrence)
  const tzList = useMemo(() => TIMEZONES.includes(f.tz ?? '') ? TIMEZONES : [f.tz ?? 'UTC', ...TIMEZONES], [f.tz])
  function save() {
    if (!f.title.trim()) { setErr('Give the event a title.'); return }
    if (f.endDate && f.endDate < f.date) { setErr('End date is before the start date.'); return }
    if (!f.allDay && f.startTime && f.endTime && (!f.endDate || f.endDate === f.date) && f.endTime <= f.startTime) { setErr('End time must be after the start time.'); return }
    saveEvent({ ...f, title: f.title.trim(), endDate: f.endDate && f.endDate !== f.date ? f.endDate : null, startTime: f.allDay ? null : f.startTime ?? null, endTime: f.allDay ? null : f.endTime ?? null })
    toast(existing ? 'Event updated' : 'Event created', { undo: true }); onClose()
  }
  async function del() {
    if (!existing) return
    if (existing.recurrence && date) {
      const v = await confirmDialog({ title: 'Delete recurring event', body: 'Delete only this occurrence, or every occurrence in the series?', choices: [{ label: 'This occurrence', value: 'one' }, { label: 'All occurrences', value: 'all', danger: true }] })
      if (v === 'one') { deleteEventOccurrence(existing.id, date); toast('Occurrence deleted', { undo: true }); onClose() }
      if (v === 'all') { deleteEvent(existing.id); toast('Event deleted', { undo: true }); onClose() }
    } else if (await confirmDialog({ title: `Delete “${existing.title}”?`, confirm: 'Delete', danger: true })) { deleteEvent(existing.id); toast('Event deleted', { undo: true }); onClose() }
  }
  const rems = f.reminders ?? []
  return <Modal open onClose={onClose} title={existing ? 'Edit event' : 'New event'} wide footer={<>{existing && <button className="btn-danger mr-auto" onClick={del}><Trash2 size={14} />Delete</button>}<button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save} data-testid="event-save">Save</button></>}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); save() }}>
      <Field label="Title" error={err}><input className="input" autoFocus value={f.title} onChange={e => { setF({ ...f, title: e.target.value }); setErr(null) }} placeholder="e.g. Dentist" data-testid="event-title" /></Field>
      <label className="flex items-center gap-2 text-sm text-ink-300"><input type="checkbox" checked={!!f.allDay} onChange={e => setF({ ...f, allDay: e.target.checked })} />All day</label>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Start date"><input type="date" className="input" value={f.date} onChange={e => setF({ ...f, date: e.target.value || f.date })} /></Field>
        {!f.allDay && <Field label="Start time"><input type="time" className="input" value={f.startTime ?? ''} onChange={e => { const v = e.target.value; if (!v) return; const dur = f.startTime && f.endTime && f.endTime > f.startTime ? timeToMin(f.endTime) - timeToMin(f.startTime) : 60; setF({ ...f, startTime: v, endTime: minToTime(Math.min(1439, timeToMin(v) + dur)) }) }} data-testid="event-start" /></Field>}
        <Field label="End date"><input type="date" className="input" value={f.endDate ?? f.date} min={f.date} onChange={e => setF({ ...f, endDate: e.target.value })} /></Field>
        {!f.allDay && <Field label="End time"><input type="time" className="input" value={f.endTime ?? ''} onChange={e => setF({ ...f, endTime: e.target.value })} /></Field>}
      </div>
      {!f.allDay && <Field label="Time zone" hint={f.tz !== prefs.timezone ? `Shown in your zone (${prefs.timezone}) on the calendar.` : undefined}><select className="input" value={f.tz} onChange={e => setF({ ...f, tz: e.target.value })}>{tzList.map(z => <option key={z}>{z}</option>)}</select></Field>}
      <Field label="Location"><input className="input" value={f.location ?? ''} onChange={e => setF({ ...f, location: e.target.value })} /></Field>
      <Field label="Description"><textarea className="textarea" rows={2} value={f.description ?? ''} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="Color"><ColorDots colors={PROJECT_COLORS} value={f.color ?? PROJECT_COLORS[0]} onChange={color => setF({ ...f, color })} /></Field>
      <div><div className="flex items-center justify-between"><span className="label">Repeat</span><button type="button" className="text-xs text-ink-400 hover:text-ink-100" onClick={() => setShowRec(!showRec)}>{showRec ? 'Hide' : f.recurrence ? 'Edit' : 'Add repeat'}</button></div>
        {showRec && <RecurrenceEditor value={f.recurrence ?? null} onChange={recurrence => setF({ ...f, recurrence: recurrence ? { ...recurrence, afterCompletion: false } : null })} />}
        {existing?.recurrence && <p className="text-[11px] text-ink-500 mt-1">Edits apply to the whole series. {existing.exceptions.length ? `${existing.exceptions.length} occurrence(s) removed.` : ''}</p>}</div>
      <div><span className="label">Reminders</span>
        <div className="flex flex-wrap gap-1.5 mb-2">{rems.map(r => <span key={r.id} className="chip !h-7 !px-2">{REM.find(x => x.m === r.minutesBefore)?.l ?? `${r.minutesBefore} min before`}<button type="button" onClick={() => setF({ ...f, reminders: rems.filter(x => x.id !== r.id) })} aria-label="Remove reminder"><X size={11} /></button></span>)}</div>
        <select className="input" value="" onChange={e => { if (e.target.value !== '') setF({ ...f, reminders: [...rems, { id: uid(), minutesBefore: Number(e.target.value) } as Reminder] }) }} aria-label="Add reminder"><option value="">Add reminder…</option>{REM.map(r => <option key={r.m} value={r.m}>{r.l}</option>)}</select></div>
    </form>
  </Modal>
}
