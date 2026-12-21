export const uid = (): string => (crypto as Crypto & { randomUUID?: () => string }).randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16) })
export const nowISO = () => new Date().toISOString()
export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
export function download(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a')
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function groupBy<T>(xs: T[], k: (x: T) => string): Record<string, T[]> { const o: Record<string, T[]> = {}; for (const x of xs) (o[k(x)] ??= []).push(x); return o }
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
export function fmtMoney(n: number, cur: string, hide = false) {
  if (hide) return '•••••'
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(n) } catch { return `${n.toFixed(2)} ${cur}` }
}
/**
 * HTML sanitizer for note content. Builds a fresh copy containing only allowlisted tags and attributes,
 * so nothing from the input (event handlers, nested <img onerror>, <svg>, styles…) can survive, however
 * deeply it is nested. Note HTML can come from imports and other devices, so it is never trusted.
 */
const OK_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'A', 'DIV', 'SPAN', 'HR', 'INPUT', 'LABEL'])
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEXTAREA', 'TITLE', 'SELECT', 'OPTION', 'SVG', 'MATH'])
/** Only http(s) and mailto links are ever rendered. */
export const safeHref = (url: unknown): string | undefined => typeof url === 'string' && /^(https?:|mailto:)/i.test(url.trim()) ? url.trim() : undefined
export function sanitizeHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]*>/g, '')
  const src = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstElementChild!
  const out = document.implementation.createHTMLDocument('')
  const copy = (from: Node, to: Node) => {
    for (const n of [...from.childNodes]) {
      if (n.nodeType === 3) { to.appendChild(out.createTextNode(n.textContent ?? '')); continue }
      if (n.nodeType !== 1) continue
      const el = n as Element, tag = el.tagName.toUpperCase()
      if (DROP_WITH_CONTENT.has(tag)) continue
      if (!OK_TAGS.has(tag)) { copy(el, to); continue } // unwrap, but still clean everything inside
      if (tag === 'INPUT' && el.getAttribute('type') !== 'checkbox') continue
      const e = out.createElement(tag.toLowerCase())
      if (tag === 'A') { const h = safeHref(el.getAttribute('href')); if (h) e.setAttribute('href', h); e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener noreferrer') }
      if (tag === 'INPUT') { e.setAttribute('type', 'checkbox'); if (el.hasAttribute('checked')) e.setAttribute('checked', '') }
      if (el.hasAttribute('data-check')) e.setAttribute('data-check', el.getAttribute('data-check') ?? '')
      to.appendChild(e); copy(el, e)
    }
  }
  const root = out.createElement('div'); copy(src, root); return root.innerHTML
}
export const htmlToText = (html: string) => typeof DOMParser === 'undefined' ? html.replace(/<[^>]*>/g, ' ') : (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '')
