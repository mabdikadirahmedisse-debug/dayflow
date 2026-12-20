/** PREVIEW BUILDS ONLY (VITE_PREVIEW=true): explains where preview data lives and offers sample data. */
import { useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { useStore } from '../lib/store'
import { kv, storageIsTemporary } from '../lib/kv'
import { toast } from '../components/ui'
import { addSampleData, hasSampleData } from './sample'

export default function PreviewCard() {
  useStore(s => s.data.projects.length) // re-render when sample data is added or undone
  const [hidden, setHidden] = useState(() => kv.get('dayflow:preview:hidden') === '1')
  if (hidden) return null
  const temporary = storageIsTemporary()
  const has = hasSampleData()
  return <section className="card p-4 mb-6 flex flex-wrap items-center gap-3" data-testid="preview-card">
    <Sparkles size={16} className="text-ink-400 shrink-0" />
    <p className="text-sm text-ink-300 flex-1 min-w-[220px]">
      <b className="text-ink-100">Preview build.</b> Your account and data stay {temporary ? 'in memory for this visit only' : 'in this browser on this device'}; nothing is sent to a server.
      {has ? ' Sample data is loaded: undo it from the toast, or delete items as usual.' : ' Add sample data to explore every page.'}
    </p>
    {!has && <button className="btn-primary !h-9" data-testid="add-sample" onClick={() => { const n = addSampleData(); if (n) toast(`Sample data added (${n} items)`, { undo: true }) }}>Add sample data</button>}
    <button className="btn-ghost !h-9 !w-9 !px-0" aria-label="Hide preview note" onClick={() => { kv.set('dayflow:preview:hidden', '1'); setHidden(true) }}><X size={15} /></button>
  </section>
}
