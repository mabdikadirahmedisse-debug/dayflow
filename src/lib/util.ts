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
/** Minimal HTML sanitizer for note content (allowlist of tags/attrs). */
const OK_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'A', 'DIV', 'SPAN', 'HR', 'INPUT', 'LABEL'])
export function sanitizeHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]*>/g, '')
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const walk = (el: Element) => {
    for (const c of [...el.children]) {
      if (!OK_TAGS.has(c.tagName)) { c.replaceWith(...[...c.childNodes]); continue }
      for (const a of [...c.attributes]) {
        const keep = (c.tagName === 'A' && a.name === 'href' && /^(https?:|mailto:)/i.test(a.value)) || (c.tagName === 'INPUT' && (a.name === 'type' || a.name === 'checked') && (a.name !== 'type' || a.value === 'checkbox')) || a.name === 'data-check'
        if (!keep) c.removeAttribute(a.name)
      }
      if (c.tagName === 'A') { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer') }
      if (c.tagName === 'INPUT' && c.getAttribute('type') !== 'checkbox') { c.remove(); continue }
      walk(c)
    }
  }
  walk(doc.body.firstElementChild!); return doc.body.firstElementChild!.innerHTML
}
export const htmlToText = (html: string) => typeof DOMParser === 'undefined' ? html.replace(/<[^>]*>/g, ' ') : (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '')
