import { useMemo, ReactNode } from 'react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, LineChart, Line, Legend } from 'recharts'
import { usePrefs } from '../lib/store'

/** Resolves theme CSS variables into concrete colors (SVG presentation attributes can't read var()). */
export function useChartColors() {
  const prefs = usePrefs()
  return useMemo(() => {
    const cs = getComputedStyle(document.documentElement); const v = (n: string) => `rgb(${cs.getPropertyValue(n).trim().split(/\s+/).join(',')})`
    const dark = document.documentElement.classList.contains('dark')
    // Two-series slots (validated categorical slots 1 & 2 of the reference palette, stepped per mode)
    return { accent: v('--accent'), grid: v('--c-800'), axis: v('--c-500'), text: v('--c-300'), surface: v('--c-900'), a: dark ? '#338ced' : '#257de0', b: dark ? '#e76624' : '#f47230', dark }
  }, [prefs.theme, prefs.accent])
}
export function ChartTip({ active, payload, label, fmt }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; fmt?: (n: number) => string }) {
  if (!active || !payload?.length) return null
  return <div className="rounded-lg border border-ink-700 bg-ink-900/95 px-3 py-2 text-xs shadow-xl">
    <div className="text-ink-400 mb-1">{label}</div>
    {payload.map(p => <div key={p.name} className="flex items-center gap-2 text-ink-100"><span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />{payload.length > 1 && <span className="text-ink-400">{p.name}</span>}<span className="tabular-nums font-medium ml-auto">{fmt ? fmt(p.value) : p.value}</span></div>)}
  </div>
}
export function BarSeries({ data, x, y, height = 200, fmt, name = 'Value' }: { data: Record<string, unknown>[]; x: string; y: string; height?: number; fmt?: (n: number) => string; name?: string }) {
  const c = useChartColors()
  return <ResponsiveContainer width="100%" height={height}><BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
    <CartesianGrid vertical={false} stroke={c.grid} />
    <XAxis dataKey={x} tick={{ fill: c.axis, fontSize: 11 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
    <YAxis tick={{ fill: c.axis, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} tickFormatter={fmt as never} />
    <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={<ChartTip fmt={fmt} />} />
    <Bar dataKey={y} name={name} fill={c.accent} radius={[4, 4, 0, 0]} maxBarSize={28} />
  </BarChart></ResponsiveContainer>
}
export function TwoBars({ data, x, a, b, an, bn, height = 220, fmt }: { data: Record<string, unknown>[]; x: string; a: string; b: string; an: string; bn: string; height?: number; fmt?: (n: number) => string }) {
  const c = useChartColors()
  return <ResponsiveContainer width="100%" height={height}><BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2}>
    <CartesianGrid vertical={false} stroke={c.grid} />
    <XAxis dataKey={x} tick={{ fill: c.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
    <YAxis tick={{ fill: c.axis, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={fmt as never} width={56} />
    <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={<ChartTip fmt={fmt} />} />
    <Legend iconType="square" iconSize={8} wrapperStyle={{ fontSize: 11, color: c.text }} />
    <Bar dataKey={a} name={an} fill={c.a} radius={[4, 4, 0, 0]} maxBarSize={22} />
    <Bar dataKey={b} name={bn} fill={c.b} radius={[4, 4, 0, 0]} maxBarSize={22} />
  </BarChart></ResponsiveContainer>
}
export function LineSeries({ data, x, y, height = 200, fmt, name = 'Value', domain }: { data: Record<string, unknown>[]; x: string; y: string; height?: number; fmt?: (n: number) => string; name?: string; domain?: [number, number] }) {
  const c = useChartColors()
  return <ResponsiveContainer width="100%" height={height}><LineChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
    <CartesianGrid vertical={false} stroke={c.grid} />
    <XAxis dataKey={x} tick={{ fill: c.axis, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={16} />
    <YAxis tick={{ fill: c.axis, fontSize: 11 }} axisLine={false} tickLine={false} domain={domain} tickFormatter={fmt as never} />
    <Tooltip cursor={{ stroke: c.axis, strokeDasharray: '3 3' }} content={<ChartTip fmt={fmt} />} />
    <Line type="monotone" dataKey={y} name={name} stroke={c.accent} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: c.surface, strokeWidth: 2 }} />
  </LineChart></ResponsiveContainer>
}
/** Ranked horizontal bars in plain HTML (labels in text ink, bar carries magnitude). */
export function RankBars({ rows, fmt }: { rows: { label: ReactNode; value: number; sub?: ReactNode; color?: string }[]; fmt: (n: number) => string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return <div className="space-y-2.5">{rows.map((r, i) => <div key={i} title={fmt(r.value)}>
    <div className="flex justify-between text-xs mb-1"><span className="text-ink-200 truncate">{r.label}</span><span className="text-ink-400 tabular-nums">{fmt(r.value)}{r.sub}</span></div>
    <div className="h-1.5 rounded-full bg-ink-800"><div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: r.color ?? 'rgb(var(--accent))' }} /></div>
  </div>)}</div>
}
