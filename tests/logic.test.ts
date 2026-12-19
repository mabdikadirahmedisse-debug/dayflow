import { describe, it, expect } from 'vitest'
import { parseQuickAdd } from '../src/lib/nlp'
import { nextDue, occurrencesBetween, describeRecurrence } from '../src/lib/recur'
import { runFilter } from '../src/lib/filter'
import { zonedToEpoch, convertZone, addMonths } from '../src/lib/dates'

// 2026-12-19 is a Saturday
const ctx = { today: '2026-12-19', nowTime: '10:00', projects: [{ id: 'p1', name: 'Work' }, { id: 'p2', name: 'Home Reno' }], labels: [{ id: 'l1', name: 'errand' }] }
const P = (s: string) => parseQuickAdd(s, ctx)

describe('natural language', () => {
  it('spec example: Study mathematics every Monday at 6 PM', () => {
    const r = P('Study mathematics every Monday at 6 PM')
    expect(r.title).toBe('Study mathematics')
    expect(r.recurrence).toMatchObject({ freq: 'week', interval: 1, byWeekday: [1] })
    expect(r.dueTime).toBe('18:00'); expect(r.dueDate).toBe('2026-12-21'); expect(r.uncertain).toEqual([])
  })
  it('dates, priority, project, labels', () => {
    const r = P('Buy milk tomorrow p1 #work @errand')
    expect(r).toMatchObject({ title: 'Buy milk', dueDate: '2026-12-20', priority: 1, projectId: 'p1', labelIds: ['l1'] })
    expect(P('Call mom #"Home Reno" fri').projectId).toBe('p2')
    expect(P('Call mom #home_reno fri').dueDate).toBe('2026-12-25')
    expect(P('Pay rent jan 3').dueDate).toBe('2027-01-03')
    expect(P('Party 31 dec 2026 at 9pm')).toMatchObject({ dueDate: '2026-12-31', dueTime: '21:00', title: 'Party' })
    expect(P('Thing in 3 days').dueDate).toBe('2026-12-22')
    expect(P('Thing next week').dueDate).toBe('2026-12-21')
    expect(P('Meet at 14:30').dueTime).toBe('14:30')
    expect(P('Meet at 9am').dueDate).toBe('2026-12-20') // 9am already passed today (now 10:00)
    expect(P('Review for 45m today').durationMin).toBe(45)
  })
  it('flags uncertainty', () => {
    expect(P('Gym at 6').uncertain.length).toBe(1)
    expect(P('Pay 3/4').uncertain.length).toBe(1)
    expect(P('Do it #newproj').uncertain[0]).toMatch(/created/)
    expect(P('Do it @newlabel').newLabels).toEqual(['newlabel'])
  })
  it('recurrence phrases', () => {
    expect(P('Standup every weekday at 9:15am').recurrence).toMatchObject({ freq: 'week', byWeekday: [1, 2, 3, 4, 5] })
    expect(P('Water plants every 3 days').recurrence).toMatchObject({ freq: 'day', interval: 3 })
    expect(P('Rent every month on the 1st').recurrence).toMatchObject({ freq: 'month', monthDay: 1 })
    expect(P('Rent every month on the 1st').dueDate).toBe('2027-01-01')
    expect(P('Bins every other tuesday').recurrence).toMatchObject({ freq: 'week', interval: 2, byWeekday: [2] })
    expect(P('Report every! week').recurrence).toMatchObject({ afterCompletion: true })
    expect(P('Run every mon, wed and fri').recurrence!.byWeekday).toEqual([1, 3, 5])
    expect(P('Bday yearly').recurrence).toMatchObject({ freq: 'year' })
    expect(P('Pill daily until jan 5').recurrence).toMatchObject({ freq: 'day', until: '2027-01-05' })
    expect(P('Pill daily until jan 5').title).toBe('Pill')
  })
  it('does not eat words that contain keywords', () => {
    expect(P('Monday.com migration').title).toContain('.com migration')
    expect(P('Email todd about stuff').title).toBe('Email todd about stuff')
    expect(P('Fix p10 bug').priority).toBeNull()
  })
})

describe('recurrence', () => {
  it('daily on time, late and early', () => {
    const r = { freq: 'day' as const, interval: 1 }
    expect(nextDue(r, '2026-12-19', '2026-12-19')).toBe('2026-12-20')
    expect(nextDue(r, '2026-12-14', '2026-12-19')).toBe('2026-12-20') // overdue: lands in future, schedule kept
    expect(nextDue(r, '2026-12-25', '2026-12-19')).toBe('2026-12-26') // early completion
  })
  it('weekly with weekdays and interval', () => {
    expect(nextDue({ freq: 'week', interval: 1, byWeekday: [1, 3] }, '2026-12-21', '2026-12-21')).toBe('2026-12-23')
    expect(nextDue({ freq: 'week', interval: 2, byWeekday: [2] }, '2026-12-22', '2026-12-22')).toBe('2027-01-05')
  })
  it('monthly clamps and keeps anchor day', () => {
    expect(nextDue({ freq: 'month', interval: 1, monthDay: 31 }, '2027-01-31', '2027-01-31')).toBe('2027-02-28')
    expect(nextDue({ freq: 'month', interval: 1, monthDay: 31 }, '2027-02-28', '2027-02-28')).toBe('2027-03-31')
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
  })
  it('after completion and until', () => {
    expect(nextDue({ freq: 'week', interval: 1, afterCompletion: true }, '2026-12-01', '2026-12-19')).toBe('2026-12-26')
    expect(nextDue({ freq: 'day', interval: 1, until: '2026-12-20' }, '2026-12-20', '2026-12-20')).toBeNull()
  })
  it('occurrences and descriptions', () => {
    expect(occurrencesBetween({ freq: 'week', interval: 1, byWeekday: [1] }, '2026-12-07', '2026-12-01', '2026-12-31')).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
    expect(occurrencesBetween({ freq: 'day', interval: 1 }, '2020-01-01', '2026-12-30', '2026-12-31')).toEqual(['2026-12-30', '2026-12-31'])
    expect(describeRecurrence({ freq: 'week', interval: 1, byWeekday: [1, 2, 3, 4, 5] })).toBe('Every weekday')
  })
})

describe('filters', () => {
  const base = { id: '', createdAt: '', updatedAt: '', description: '', dueTime: null, durationMin: null, sectionId: null, parentId: null, recurrence: null, reminders: [], comments: [], links: [], completed: false, completedAt: null, completedCount: 0, archived: false, order: 0 }
  const tasks = [
    { ...base, id: 'a', title: 'A', dueDate: '2026-12-18', priority: 1, projectId: 'p1', labelIds: ['l1'] },
    { ...base, id: 'b', title: 'B', dueDate: '2026-12-19', priority: 4, projectId: null, labelIds: [] },
    { ...base, id: 'c', title: 'C report', dueDate: null, priority: 2, projectId: 'p1', labelIds: [] },
  ] as any
  const fc = { today: '2026-12-19', projectName: (id: string | null) => id === 'p1' ? 'Work' : '', labelName: (id: string) => id === 'l1' ? 'errand' : '' }
  const ids = (q: string) => runFilter(q, tasks, fc).tasks.map((t: any) => t.id)
  it('evaluates boolean queries', () => {
    expect(ids('overdue')).toEqual(['a']); expect(ids('today')).toEqual(['a', 'b'])
    expect(ids('#work & !@errand')).toEqual(['c']); expect(ids('(p1 | p2) & #work')).toEqual(['a', 'c'])
    expect(ids('no date | inbox')).toEqual(['b', 'c']); expect(ids('search: report')).toEqual(['c'])
    expect(runFilter('bogus', tasks, fc).error).toMatch(/Unknown/)
    expect(runFilter('(p1', tasks, fc).error).toMatch(/parenthesis/)
  })
})

describe('time zones', () => {
  it('converts wall clock', () => {
    expect(new Date(zonedToEpoch('2026-07-01', '09:00', 'America/New_York')).toISOString()).toBe('2026-07-01T13:00:00.000Z')
    expect(convertZone('2026-12-19', '23:30', 'UTC', 'Asia/Tokyo')).toEqual({ date: '2026-12-20', time: '08:30' })
  })
})
