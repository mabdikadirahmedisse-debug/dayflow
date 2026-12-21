import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { NotebookPen, Plus, Search, Pin, Archive, Trash2, Bold, Italic, Underline, List, ListOrdered, Heading2, Quote, Code, Link2, ListChecks, FolderPlus, ArrowLeft, MoreHorizontal, Pencil, ArchiveRestore, Folder } from 'lucide-react'
import { Note } from '../lib/types'
import { useData } from '../lib/store'
import { saveNote, deleteNote, saveNoteFolder, deleteNoteFolder, noteToTasks } from '../lib/actions'
import { sanitizeHtml, htmlToText, cx } from '../lib/util'
import { PageHeader, Empty, confirmDialog, toast, Modal, Field, Menu, MenuItem, promptDialog } from '../components/ui'

export function NotesPage() {
  const notes = useData('notes'), folders = useData('noteFolders')
  const [params, setParams] = useSearchParams()
  const openId = params.get('open')
  const [q, setQ] = useState(''); const [folder, setFolder] = useState<string | 'all' | 'archived' | 'pinned'>('all'); const [tag, setTag] = useState<string | null>(null)
  const tags = useMemo(() => [...new Set(notes.flatMap(n => n.tags))].sort(), [notes])
  const list = notes.filter(n => (folder === 'archived' ? n.archived : !n.archived) && (folder === 'pinned' ? n.pinned : true) && (folder === 'all' || folder === 'archived' || folder === 'pinned' || n.folderId === folder) && (!tag || n.tags.includes(tag)) && (!q || (n.title + ' ' + htmlToText(n.html) + ' ' + n.tags.join(' ')).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
  const current = notes.find(n => n.id === openId)
  const open = (id: string | null) => setParams(id ? { open: id } : {})
  const create = () => { const n = saveNote({ title: '', folderId: folder !== 'all' && folder !== 'archived' && folder !== 'pinned' ? folder : null, tags: tag ? [tag] : [] }); open(n!.id) }
  return <><PageHeader icon={<NotebookPen size={24} className="text-ink-400" />} title="Notes" subtitle={`${notes.filter(n => !n.archived).length} notes`} actions={<button className="btn-primary" onClick={create} data-testid="new-note"><Plus size={15} />New note</button>} />
    <div className="grid md:grid-cols-[280px_1fr] gap-5">
      <div className={cx('space-y-3', current && 'hidden md:block')}>
        <div className="relative"><Search size={14} className="absolute left-3 top-2.5 text-ink-500" /><input className="input !pl-9" placeholder="Search notes" value={q} onChange={e => setQ(e.target.value)} aria-label="Search notes" /></div>
        <div className="flex flex-wrap gap-1.5">
          {[['all', 'All'], ['pinned', 'Pinned'], ['archived', 'Archived']].map(([v, l]) => <button key={v} className={cx('chip !h-7 !px-2.5', folder === v && '!border-ink-300 !text-ink-50')} onClick={() => setFolder(v)}>{l}</button>)}
          {folders.map(f => <span key={f.id} className={cx('chip !h-7 !pl-2.5 !pr-1', folder === f.id && '!border-ink-300 !text-ink-50')}><button className="flex items-center gap-1" onClick={() => setFolder(f.id)}><Folder size={11} />{f.name}</button>
            <Menu label="Folder actions" trigger={o => <button onClick={o} aria-label={`Folder ${f.name} actions`} className="px-0.5"><MoreHorizontal size={12} /></button>}>{c => <><MenuItem icon={<Pencil size={13} />} onClick={async () => { c(); const n = await promptDialog('Rename folder', f.name); if (n) saveNoteFolder(n, f.id) }}>Rename</MenuItem><MenuItem danger icon={<Trash2 size={13} />} onClick={async () => { c(); if (await confirmDialog({ title: `Delete folder “${f.name}”?`, body: 'Notes inside are kept (moved out of the folder).', confirm: 'Delete', danger: true })) { deleteNoteFolder(f.id); setFolder('all') } }}>Delete</MenuItem></>}</Menu></span>)}
          <button className="chip !h-7 !px-2 hover:border-ink-500" onClick={async () => { const n = await promptDialog('New folder', '', 'e.g. Ideas'); if (n) saveNoteFolder(n) }} aria-label="New folder"><FolderPlus size={12} /></button>
        </div>
        {tags.length > 0 && <div className="flex flex-wrap gap-1">{tags.map(t => <button key={t} className={cx('text-[11px] px-1.5 rounded', tag === t ? 'bg-ink-50 text-ink-950' : 'text-ink-500 hover:text-ink-200')} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>)}</div>}
        <div className="space-y-1.5">{!list.length ? <div className="text-sm text-ink-500 py-8 text-center">{q ? 'No notes match.' : 'No notes here yet.'}</div> : list.map(n => <button key={n.id} onClick={() => open(n.id)} className={cx('w-full text-left rounded-xl border px-3.5 py-3 transition-colors', n.id === openId ? 'border-ink-500 bg-ink-800/60' : 'border-ink-800 hover:border-ink-700 bg-ink-900/40')} data-testid="note-item">
          <div className="flex items-center gap-1.5 text-sm font-medium text-ink-100">{n.pinned && <Pin size={11} className="text-accent" />}<span className="truncate">{n.title || 'Untitled'}</span></div>
          <div className="text-xs text-ink-500 line-clamp-2 mt-0.5">{htmlToText(n.html).slice(0, 140) || 'Empty note'}</div>
          <div className="text-[10px] text-ink-500 mt-1.5">{new Date(n.updatedAt).toLocaleDateString()}{n.tags.length > 0 && ' · ' + n.tags.map(t => '#' + t).join(' ')}</div>
        </button>)}</div>
      </div>
      <div className={cx(!current && 'hidden md:block')}>{current ? <NoteEditor key={current.id} n={current} onBack={() => open(null)} /> : <div className="card"><Empty icon={<NotebookPen size={20} />} title="Select or create a note" body="Rich text, checklists, tags, folders — and turn any line into a task." action={<button className="btn-outline" onClick={create}>New note</button>} /></div>}</div>
    </div>
  </>
}

function NoteEditor({ n, onBack }: { n: Note; onBack: () => void }) {
  const projects = useData('projects'), goals = useData('goals'), folders = useData('noteFolders')
  const ed = useRef<HTMLDivElement>(null)
  const [title, setTitle] = useState(n.title)
  const [tagText, setTagText] = useState('')
  const [saved, setSaved] = useState(true)
  const [toTasks, setToTasks] = useState<string[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => { if (ed.current) ed.current.innerHTML = sanitizeHtml(n.html) }, [])
  const flush = () => { if (!ed.current) return; const html = sanitizeHtml(ed.current.innerHTML); if (html !== n.html) saveNote({ id: n.id, html }); setSaved(true) }
  useEffect(() => () => { clearTimeout(timer.current); flush() }, [])
  const changed = () => { setSaved(false); clearTimeout(timer.current); timer.current = setTimeout(flush, 600) }
  const cmd = (c: string, v?: string) => { ed.current?.focus(); document.execCommand(c, false, v); changed() }
  const checklist = () => { ed.current?.focus(); document.execCommand('insertHTML', false, '<div><input type="checkbox">&nbsp;</div>'); changed() }
  function convert() {
    const sel = window.getSelection()?.toString().trim()
    const items = sel ? sel.split('\n').map(s => s.trim()).filter(Boolean) : [...(ed.current?.querySelectorAll('li, div:has(> input[type=checkbox]:not(:checked))') ?? [])].map(e => (e.textContent ?? '').trim()).filter(Boolean)
    setToTasks(items.length ? items : [n.title || htmlToText(n.html).split('\n')[0] || 'Follow up on note'])
  }
  return <div className="card p-4 md:p-6">
    <div className="flex items-center justify-between gap-2 mb-3">
      <button className="btn-ghost !px-2 md:hidden" onClick={onBack}><ArrowLeft size={15} />Notes</button>
      <span className="text-[11px] text-ink-500">{saved ? 'Saved' : 'Saving…'}</span>
      <div className="flex gap-1">
        <button className="btn-outline !h-8 text-xs" onClick={convert} title="Turn selected text or list items into tasks" data-testid="note-to-tasks"><ListChecks size={14} />To tasks</button>
        <button className="btn-icon" onClick={() => saveNote({ id: n.id, pinned: !n.pinned })} aria-pressed={n.pinned} aria-label={n.pinned ? 'Unpin' : 'Pin'}><Pin size={15} className={n.pinned ? 'text-accent' : ''} /></button>
        <button className="btn-icon" onClick={() => { saveNote({ id: n.id, archived: !n.archived }); toast(n.archived ? 'Note restored' : 'Note archived', { undo: true }) }} aria-label={n.archived ? 'Unarchive' : 'Archive'}>{n.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}</button>
        <button className="btn-icon hover:!text-red-400" onClick={async () => { if (await confirmDialog({ title: 'Delete note?', body: 'Tasks created from it are kept.', confirm: 'Delete', danger: true })) { clearTimeout(timer.current); deleteNote(n.id); onBack(); toast('Note deleted', { undo: true }) } }} aria-label="Delete note"><Trash2 size={15} /></button>
      </div>
    </div>
    <input className="w-full bg-transparent text-2xl font-semibold text-ink-50 outline-none placeholder:text-ink-600" placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} onBlur={() => title !== n.title && saveNote({ id: n.id, title })} data-testid="note-title" />
    <div className="flex flex-wrap items-center gap-2 mt-3 text-xs">
      <select className="input !h-7 !w-auto text-xs" value={n.folderId ?? ''} onChange={e => saveNote({ id: n.id, folderId: e.target.value || null })} aria-label="Folder"><option value="">No folder</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
      <select className="input !h-7 !w-auto text-xs max-w-[160px]" value={n.projectId ?? ''} onChange={e => saveNote({ id: n.id, projectId: e.target.value || null })} aria-label="Linked project"><option value="">No project</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <select className="input !h-7 !w-auto text-xs max-w-[160px]" value={n.goalId ?? ''} onChange={e => saveNote({ id: n.id, goalId: e.target.value || null })} aria-label="Linked goal"><option value="">No goal</option>{goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select>
      {n.tags.map(t => <span key={t} className="chip !h-6">#{t}<button onClick={() => saveNote({ id: n.id, tags: n.tags.filter(x => x !== t) })} aria-label={`Remove tag ${t}`}>×</button></span>)}
      <input className="bg-transparent outline-none text-xs text-ink-300 w-24 placeholder:text-ink-600" placeholder="+ tag" value={tagText} onChange={e => setTagText(e.target.value)} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ',') && tagText.trim()) { e.preventDefault(); const t = tagText.trim().replace(/^#/, '').toLowerCase(); if (!n.tags.includes(t)) saveNote({ id: n.id, tags: [...n.tags, t] }); setTagText('') } }} aria-label="Add tag" />
    </div>
    <div className="flex flex-wrap gap-0.5 mt-4 pb-2 border-b border-ink-800 sticky top-0 bg-ink-900/95 z-10" role="toolbar" aria-label="Formatting">
      {[[<Bold size={14} />, 'bold', 'Bold'], [<Italic size={14} />, 'italic', 'Italic'], [<Underline size={14} />, 'underline', 'Underline']].map(([i, c, l]) => <button key={c as string} className="btn-icon" onMouseDown={e => { e.preventDefault(); cmd(c as string) }} aria-label={l as string}>{i}</button>)}
      <button className="btn-icon" onMouseDown={e => { e.preventDefault(); cmd('formatBlock', 'h2') }} aria-label="Heading"><Heading2 size={14} /></button>
      <button className="btn-icon" onMouseDown={e => { e.preventDefault(); cmd('insertUnorderedList') }} aria-label="Bulleted list"><List size={14} /></button>
      <button className="btn-icon" onMouseDown={e => { e.preventDefault(); cmd('insertOrderedList') }} aria-label="Numbered list"><ListOrdered size={14} /></button>
      <button className="btn-icon" onMouseDown={e => { e.preventDefault(); checklist() }} aria-label="Checklist item"><ListChecks size={14} /></button>
      <button className="btn-icon" onMouseDown={e => { e.preventDefault(); cmd('formatBlock', 'blockquote') }} aria-label="Quote"><Quote size={14} /></button>
      <button className="btn-icon" onMouseDown={e => { e.preventDefault(); cmd('formatBlock', 'pre') }} aria-label="Code block"><Code size={14} /></button>
      <button className="btn-icon" onMouseDown={async e => { e.preventDefault(); const sel = window.getSelection(); const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null; const u = await promptDialog('Link address', 'https://'); if (u && /^(https?:|mailto:)/i.test(u)) { if (range) { sel!.removeAllRanges(); sel!.addRange(range) } cmd('createLink', u) } else if (u) toast('Links must start with https://, http:// or mailto:', { kind: 'err' }) }} aria-label="Link"><Link2 size={14} /></button>
    </div>
    <div ref={ed} contentEditable suppressContentEditableWarning className="prose-note min-h-[45vh] outline-none text-[15px] leading-relaxed text-ink-200 mt-4" data-placeholder="Start writing…" onInput={changed} onBlur={flush}
      onClick={e => { const t = e.target as HTMLInputElement; if (t.tagName === 'INPUT' && t.type === 'checkbox') { if (t.checked) t.setAttribute('checked', ''); else t.removeAttribute('checked'); changed() } }} aria-label="Note body" role="textbox" aria-multiline="true" data-testid="note-body" />
    {toTasks && <ConvertDialog items={toTasks} noteId={n.id} defaultProject={n.projectId} onClose={() => setToTasks(null)} />}
  </div>
}
function ConvertDialog({ items, noteId, defaultProject, onClose }: { items: string[]; noteId: string; defaultProject: string | null; onClose: () => void }) {
  const projects = useData('projects')
  const [sel, setSel] = useState(items.map(() => true)); const [projectId, setP] = useState(defaultProject ?? '')
  const chosen = items.filter((_, i) => sel[i])
  return <Modal open onClose={onClose} title="Create tasks from note" footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!chosen.length} onClick={() => { noteToTasks(noteId, chosen, projectId || null); toast(`${chosen.length} task${chosen.length > 1 ? 's' : ''} created`, { undo: true }); onClose() }} data-testid="convert-confirm">Create {chosen.length} task{chosen.length === 1 ? '' : 's'}</button></>}>
    <div className="space-y-3"><div className="space-y-1 max-h-64 overflow-y-auto">{items.map((it, i) => <label key={i} className="flex items-center gap-2 text-sm text-ink-200"><input type="checkbox" checked={sel[i]} onChange={() => setSel(s => s.map((x, j) => j === i ? !x : x))} />{it}</label>)}</div>
      <Field label="Project"><select className="input" value={projectId} onChange={e => setP(e.target.value)}><option value="">Inbox</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <p className="text-xs text-ink-500">Each task links back to this note.</p></div>
  </Modal>
}
