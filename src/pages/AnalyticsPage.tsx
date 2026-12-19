import { useMemo, useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { useData, usePrefs } from '../lib/store'
import { useToday, projectProgress, habitStats, goalProgress, activeTasks } from '../lib/selectors'
import { addDays, monthKey, addMonths, MONTHS, parseYMD, formatDate } from '../lib/dates'
import { fmtMoney, sum } from '../lib/util'
import { PageHeader, StatTile, Segmented, Empty, Progress } from '../components/ui'
import { BarSeries, LineSeries, TwoBars, RankBars } from '../components/charts'

export function AnalyticsPage() {
  const tasks = useData('tasks'), completions = useData('completions'), projects = useData('projects'), habits = useData('habits'), logs = useData('habitLogs'), goals = useData('goals'), txs = useData('transactions')
  const today = useToday(); const prefs = usePrefs()
  const [range, setRange] = useState<'14' | '30' | '90'>('30')
  const n = Number(range)
  const daily = useMemo(() => Array.from({ length: n }, (_, i) => { const d = addDays(today, i - n + 1); return { d: formatDate(d, prefs.dateFormat, false), n: completions.filter(c => c.date === d).length } }), [completions, today, n, prefs.dateFormat])
  const inRange = completions.filter(c => c.date > addDays(today, -n))
  const prev = completions.filter(c => c.date > addDays(today, -2 * n) && c.date <= addDays(today, -n))
  const created = tasks.filter(t => t.createdAt.slice(0, 10) > addDays(today, -n)).length
  const activeDays = new Set(inRange.map(c => c.date)).size
  // 7-day rolling average for trend line
  const rolling = daily.map((x, i) => ({ d: x.d, avg: +(sum(daily.slice(Math.max(0, i - 6), i + 1).map(y => y.n)) / Math.min(7, i + 1)).toFixed(2) }))
  const monthly = Array.from({ length: 6 }, (_, i) => { const k = monthKey(addMonths(today.slice(0, 7) + '-01', i - 5)); const done = completions.filter(c => c.date.startsWith(k)).length; const made = tasks.filter(t => t.createdAt.startsWith(k)).length; return { m: MONTHS[parseYMD(k + '-01')[1] - 1].slice(0, 3), Completed: done, Created: made } })
  const byWeekday = [1, 2, 3, 4, 5, 6, 0].map(w => ({ d: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][w], n: inRange.filter(c => new Date(c.date + 'T00:00:00Z').getUTCDay() === w).length }))
  const overdue = activeTasks(tasks).filter(t => t.dueDate && t.dueDate < today).length
  const cur = prefs.baseCurrency; const ctx = txs.filter(t => t.currency === cur)
  const fin = Array.from({ length: 6 }, (_, i) => { const k = monthKey(addMonths(today.slice(0, 7) + '-01', i - 5)); const xs = ctx.filter(t => t.date.startsWith(k)); return { m: MONTHS[parseYMD(k + '-01')[1] - 1].slice(0, 3), Income: sum(xs.filter(t => t.type === 'income').map(t => t.amount)), Expenses: sum(xs.filter(t => t.type === 'expense').map(t => t.amount)) } })
  const hasAny = completions.length || tasks.length || habits.length || txs.length
  if (!hasAny) return <><PageHeader icon={<BarChart3 size={24} className="text-ink-400" />} title="Analytics" /><Empty icon={<BarChart3 size={20} />} title="No data yet" body="Analytics are calculated only from your real activity. Add and complete tasks, check habits or record transactions to see insights here." /></>
  return <><PageHeader icon={<BarChart3 size={24} className="text-ink-400" />} title="Analytics" subtitle="Calculated from your own records — no invented scores." actions={<Segmented label="Range" value={range} onChange={setRange} options={[{ value: '14', label: '14 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />} />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
      <StatTile label="Completed" value={inRange.length} sub={prev.length || inRange.length ? `${inRange.length - prev.length >= 0 ? '+' : ''}${inRange.length - prev.length} vs previous ${n} days` : `last ${n} days`} />
      <StatTile label="Created" value={created} sub={`tasks in last ${n} days`} />
      <StatTile label="Active days" value={`${activeDays}/${n}`} sub="days with ≥1 completion" />
      <StatTile label="Open / overdue" value={`${activeTasks(tasks).length} / ${overdue}`} sub="right now" />
    </div>
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="card p-5"><div className="label">Tasks completed per day</div><BarSeries data={daily} x="d" y="n" name="Completed" /></div>
      <div className="card p-5"><div className="label">Completion trend (7-day average)</div><LineSeries data={rolling} x="d" y="avg" name="7-day avg" /></div>
      <div className="card p-5"><div className="label">Created vs completed · monthly</div><TwoBars data={monthly} x="m" a="Created" b="Completed" an="Created" bn="Completed" /></div>
      <div className="card p-5"><div className="label">Completions by weekday · last {n} days</div><BarSeries data={byWeekday} x="d" y="n" name="Completed" /></div>
      <div className="card p-5"><div className="label">Project progress</div>{projects.filter(p => p.status !== 'archived').length ? <RankBars rows={projects.filter(p => p.status !== 'archived').map(p => ({ p, pr: projectProgress(p, tasks) })).sort((a, b) => b.pr.pct - a.pr.pct).slice(0, 8).map(({ p, pr }) => ({ label: p.name, value: pr.pct, sub: <span className="text-ink-600"> · {pr.done}/{pr.total}</span> }))} fmt={v => v + '%'} /> : <div className="text-sm text-ink-500">No projects.</div>}</div>
      <div className="card p-5"><div className="label">Habit consistency · last 30 days</div>{habits.filter(h => !h.archived).length ? <RankBars rows={habits.filter(h => !h.archived).map(h => { const s = habitStats(h, logs, today, prefs.weekStart); return { label: h.name, value: s.rate, color: h.color, sub: <span className="text-ink-600"> · streak {s.streak}</span> } })} fmt={v => v + '%'} /> : <div className="text-sm text-ink-500">No habits.</div>}</div>
      <div className="card p-5"><div className="label">Goal progress</div>{goals.filter(g => g.status === 'active').length ? <div className="space-y-3">{goals.filter(g => g.status === 'active').map(g => { const pr = goalProgress(g, projects, tasks); return <div key={g.id}><div className="flex justify-between text-xs mb-1"><span className="text-ink-200">{g.title}</span><span className="text-ink-400">{pr.pct}% · {pr.basis}</span></div><Progress pct={pr.pct} /></div> })}</div> : <div className="text-sm text-ink-500">No active goals.</div>}</div>
      <div className="card p-5"><div className="label">Finance · {cur} · last 6 months</div>{ctx.length ? <TwoBars data={fin} x="m" a="Income" b="Expenses" an="Income" bn="Expenses" fmt={v => prefs.privacy.hideAmounts ? '•' : fmtMoney(v, cur).replace(/\.00$/, '')} /> : <div className="text-sm text-ink-500">No transactions in {cur}.</div>}</div>
    </div>
    <MonthlySummary />
  </>
}
function MonthlySummary() {
  const completions = useData('completions'), logs = useData('habitLogs'), txs = useData('transactions'), tasks = useData('tasks'); const today = useToday(); const prefs = usePrefs()
  const months = Array.from({ length: 6 }, (_, i) => monthKey(addMonths(today.slice(0, 7) + '-01', -i)))
  const cur = prefs.baseCurrency
  return <div className="card p-5 mt-4 overflow-x-auto"><div className="label">Monthly summaries</div>
    <table className="w-full text-sm min-w-[560px]"><thead className="text-[11px] uppercase tracking-wider text-ink-500"><tr><th className="text-left py-2">Month</th><th className="text-right">Tasks created</th><th className="text-right">Completed</th><th className="text-right">Habit check-ins</th><th className="text-right">Income ({cur})</th><th className="text-right">Expenses ({cur})</th></tr></thead>
      <tbody>{months.map(k => { const xs = txs.filter(t => t.currency === cur && t.date.startsWith(k)); return <tr key={k} className="border-t border-ink-800 tabular-nums"><td className="py-2 text-ink-200">{MONTHS[parseYMD(k + '-01')[1] - 1]} {k.slice(0, 4)}</td><td className="text-right text-ink-300">{tasks.filter(t => t.createdAt.startsWith(k)).length}</td><td className="text-right text-ink-300">{completions.filter(c => c.date.startsWith(k)).length}</td><td className="text-right text-ink-300">{logs.filter(l => l.date.startsWith(k)).length}</td><td className="text-right text-ink-300">{fmtMoney(sum(xs.filter(t => t.type === 'income').map(t => t.amount)), cur, prefs.privacy.hideAmounts)}</td><td className="text-right text-ink-300">{fmtMoney(sum(xs.filter(t => t.type === 'expense').map(t => t.amount)), cur, prefs.privacy.hideAmounts)}</td></tr> })}</tbody></table>
    <p className="text-[11px] text-ink-600 mt-2">This table doubles as the accessible data view for the charts above.</p></div>
}
