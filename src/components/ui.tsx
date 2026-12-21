import { ReactNode, useEffect, useRef, useState, createContext, useContext, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { X, Loader2, Check, AlertTriangle, Undo2 } from 'lucide-react'
import { cx } from '../lib/util'
import { undoAction, lastUndoId } from '../lib/store'
import { useSelection } from '../lib/selection'
import { Priority } from '../lib/types'

export const PRIORITY_COLOR: Record<Priority, string> = { 1: '#f0726b', 2: '#f2b25c', 3: '#7fa8ec', 4: 'rgb(var(--c-500))' }
export const PRIORITY_LABEL: Record<Priority, string> = { 1: 'Priority 1 — Urgent', 2: 'Priority 2 — High', 3: 'Priority 3 — Medium', 4: 'Priority 4 — None' }

export function Modal({ open, onClose, title, children, wide, footer, label }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean | 'xl'; footer?: ReactNode; label?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  // Callers usually pass an inline onClose, which is a new function on every render. Reading it through
  // a ref keeps the effect below from re-running on each keystroke, which used to move the focus back
  // to the first field (typing in a dialog's second field jumped into the first one).
  const closeRef = useRef(onClose); closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeRef.current() } }
    window.addEventListener('keydown', k)
    const t = setTimeout(() => { if (ref.current?.contains(document.activeElement)) return; const el = ref.current?.querySelector<HTMLElement>('[autofocus],input,textarea,select,button:not([data-close])'); el?.focus() }, 20)
    return () => { clearTimeout(t); window.removeEventListener('keydown', k); prev?.focus?.() }
  }, [open])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6 anim-fade" role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : undefined)}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={ref} className={cx('relative w-full max-h-[92vh] flex flex-col bg-ink-900 border border-ink-700 shadow-2xl rounded-t-2xl sm:rounded-2xl anim-rise', wide === 'xl' ? 'sm:max-w-4xl' : wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        {title !== undefined && <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-ink-800">
          <div className="text-[15px] font-semibold text-ink-50 min-w-0 truncate">{title}</div>
          <button data-close className="btn-icon" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>}
        <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-ink-800 flex justify-end gap-2 safe-b">{footer}</div>}
      </div>
    </div>, document.body)
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: ReactNode; error?: string | null }) {
  return <label className="block"><span className="label">{label}</span>{children}{error ? <span className="block text-xs text-red-400 mt-1">{error}</span> : hint ? <span className="block text-xs text-ink-500 mt-1">{hint}</span> : null}</label>
}
export const Spinner = ({ size = 16 }: { size?: number }) => <Loader2 size={size} className="animate-spin text-ink-400" aria-label="Loading" />
export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center justify-center text-center py-14 px-6">
    {icon && <div className="mb-4 h-12 w-12 rounded-2xl border border-ink-700 flex items-center justify-center text-ink-400">{icon}</div>}
    <div className="text-ink-100 font-medium">{title}</div>
    {body && <div className="text-sm text-ink-500 mt-1 max-w-sm">{body}</div>}
    {action && <div className="mt-5">{action}</div>}
  </div>
}
export function Check3({ checked, onChange, priority = 4, label, size = 18 }: { checked: boolean; onChange: () => void; priority?: Priority; label: string; size?: number }) {
  const c = PRIORITY_COLOR[priority]
  return <button role="checkbox" aria-checked={checked} aria-label={label} onClick={e => { e.stopPropagation(); onChange() }}
    className="group shrink-0 rounded-full border-[1.5px] flex items-center justify-center transition-all hover:scale-105"
    style={{ width: size, height: size, borderColor: c, background: checked ? c : priority < 4 ? `color-mix(in srgb, ${c} 12%, transparent)` : 'transparent' }}>
    <Check size={size - 6} strokeWidth={3} className={cx('transition-opacity', checked ? 'opacity-100 text-ink-950' : 'opacity-0 group-hover:opacity-60')} style={{ color: checked ? 'rgb(var(--c-950))' : c }} />
  </button>
}
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(o => <button key={o.value} type="button" title={o.title} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}
export function Progress({ pct, className }: { pct: number; className?: string }) {
  return <div className={cx('h-1.5 rounded-full bg-ink-800 overflow-hidden', className)} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>
}

/** Lightweight popover menu (click outside / Escape closes). */
export function Menu({ trigger, children, align = 'right', label, up }: { trigger: (open: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; label: string; up?: boolean }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent | TouchEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', h); document.addEventListener('touchstart', h); window.addEventListener('keydown', k)
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('touchstart', h); window.removeEventListener('keydown', k) }
  }, [open])
  return <div ref={ref} className="relative inline-block">
    {trigger(() => setOpen(o => !o))}
    {open && <div role="menu" aria-label={label} className={cx('absolute z-40 min-w-[200px] rounded-xl border border-ink-700 bg-ink-900 p-1 shadow-2xl anim-rise', up ? 'bottom-full mb-2 max-h-[60vh] overflow-y-auto' : 'mt-1', align === 'right' ? 'right-0' : 'left-0')}>{children(() => setOpen(false))}</div>}
  </div>
}
export function MenuItem({ onClick, children, danger, icon }: { onClick: () => void; children: ReactNode; danger?: boolean; icon?: ReactNode }) {
  return <button role="menuitem" onClick={onClick} className={cx('w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-left', danger ? 'text-red-400 hover:bg-red-500/10' : 'text-ink-200 hover:bg-ink-800')}>{icon && <span className="text-ink-400">{icon}</span>}{children}</button>
}
export const MenuSep = () => <div className="my-1 h-px bg-ink-800" />

// ---------- Toasts ----------
type Toast = { id: number; text: string; kind: 'ok' | 'err' | 'info'; undoable?: boolean; undoId?: number | null }
const ToastCtx = createContext<(text: string, opts?: { kind?: Toast['kind']; undo?: boolean }) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
let toastFn: (text: string, opts?: { kind?: Toast['kind']; undo?: boolean }) => void = () => {}
export const toast = (text: string, opts?: { kind?: Toast['kind']; undo?: boolean }) => toastFn(text, opts)
export function ToastHost({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const selecting = useSelection().active
  const push = useCallback((text: string, opts?: { kind?: Toast['kind']; undo?: boolean }) => {
    const id = Date.now() + Math.random(); setItems(x => [...x.slice(-2), { id, text, kind: opts?.kind ?? 'ok', undoable: opts?.undo, undoId: opts?.undo ? lastUndoId() : null }])
    setTimeout(() => setItems(x => x.filter(t => t.id !== id)), opts?.undo ? 6000 : 3500)
  }, [])
  toastFn = push
  return <ToastCtx.Provider value={push}>{children}
    <div className={cx('fixed z-[60] left-1/2 -translate-x-1/2 flex flex-col gap-2 items-center w-[min(92vw,420px)] pointer-events-none', selecting ? 'bottom-40 md:bottom-24' : 'bottom-20 md:bottom-6')} aria-live="polite">
      {items.map(t => <div key={t.id} className="pointer-events-auto w-full flex items-center gap-3 rounded-xl border border-ink-700 bg-ink-800/95 backdrop-blur px-4 py-2.5 shadow-2xl anim-rise text-sm">
        {t.kind === 'err' ? <AlertTriangle size={16} className="text-red-400 shrink-0" /> : <Check size={16} className="text-accent shrink-0" />}
        <span className="flex-1 text-ink-100">{t.text}</span>
        {t.undoable && <button className="flex items-center gap-1 text-ink-50 font-medium hover:underline" onClick={() => { const r = undoAction(t.undoId); setItems(x => x.filter(y => y.id !== t.id)); push(r.ok ? `Undone: ${r.label}` : r.reason, { kind: r.ok ? 'info' : 'err' }) }}><Undo2 size={14} />Undo</button>}
      </div>)}
    </div>
  </ToastCtx.Provider>
}

// ---------- Confirm dialog ----------
type ConfirmOpts = { title: string; body?: ReactNode; confirm?: string; danger?: boolean; choices?: { label: string; value: string; danger?: boolean }[]; input?: string; placeholder?: string }
let confirmFn: (o: ConfirmOpts) => Promise<string | false> = async () => false
export const confirmDialog = (o: ConfirmOpts) => confirmFn(o)
/** Styled replacement for window.prompt — resolves to the trimmed text, or null when cancelled/empty. */
export const promptDialog = async (title: string, value = '', placeholder = '') => { const v = await confirmFn({ title, input: value, placeholder, confirm: 'Save' }); return v && v.trim() ? v.trim() : null }
export function ConfirmHost() {
  const [st, setSt] = useState<(ConfirmOpts & { resolve: (v: string | false) => void }) | null>(null)
  const [text, setText] = useState('')
  confirmFn = o => new Promise(resolve => { setText(o.input ?? ''); setSt({ ...o, resolve }) })
  const done = (v: string | false) => { st?.resolve(v); setSt(null) }
  return <Modal open={!!st} onClose={() => done(false)} title={st?.title ?? ''} footer={st && <>
    <button className="btn-ghost" onClick={() => done(false)}>Cancel</button>
    {st.choices ? st.choices.map(c => <button key={c.value} className={c.danger ? 'btn-danger' : 'btn-primary'} onClick={() => done(c.value)}>{c.label}</button>)
      : <button className={st.danger ? 'btn-danger' : 'btn-primary'} onClick={() => done(st.input !== undefined ? text : 'yes')} disabled={st.input !== undefined && !text.trim()}>{st.confirm ?? 'Confirm'}</button>}
  </>}>{st?.body && <div className="text-sm text-ink-300 leading-relaxed">{st.body}</div>}
    {st?.input !== undefined && <form onSubmit={e => { e.preventDefault(); if (text.trim()) done(text) }}><input autoFocus className="input" value={text} placeholder={st.placeholder} onChange={e => setText(e.target.value)} aria-label={st.title} /></form>}</Modal>
}

export function PageHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
    <div className="min-w-0"><h1 className="h-display text-2xl md:text-[28px] flex items-center gap-3">{icon}{title}</h1>{subtitle && <div className="text-sm text-ink-500 mt-1">{subtitle}</div>}</div>
    {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
  </div>
}
export function ColorDots({ value, onChange, colors }: { value: string; onChange: (c: string) => void; colors: string[] }) {
  return <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">{colors.map(c => <button type="button" key={c} role="radio" aria-checked={value === c} aria-label={c} onClick={() => onChange(c)} className={cx('h-6 w-6 rounded-full border-2 transition-transform', value === c ? 'border-ink-50 scale-110' : 'border-transparent')} style={{ background: c }} />)}</div>
}
export function StatTile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="card p-4"><div className="label !mb-2">{label}</div><div className="text-2xl font-semibold text-ink-50 tabular-nums">{value}</div>{sub && <div className="text-xs text-ink-500 mt-1">{sub}</div>}</div>
}
