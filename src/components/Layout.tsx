import { useState, useEffect, ReactNode, Suspense } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { History, LayoutDashboard, Inbox, CalendarCheck2, CalendarRange, CalendarDays, SlidersHorizontal, AlertCircle, ListTodo, CheckCircle2, Flag, Repeat2, NotebookPen, Target, Wallet, BarChart3, Sparkles, FileUp, Settings, Plus, Search, Menu as MenuIcon, X, ChevronDown, ChevronRight, Bell, Cloud, CloudOff, HardDrive, RefreshCw, FolderPlus, MoreHorizontal, Pencil, Trash2, Star, LogOut, Folder as FolderIcon } from 'lucide-react'
import { useData, useStore, storageError } from '../lib/store'
import { useToday, projectProgress } from '../lib/selectors'
import { openQuickAdd, setPalette } from '../lib/ui'
import { useSyncStatus, syncNow } from '../lib/sync'
import { signOutFlow } from './SignOut'
import { renameFolder, deleteFolder, createFolder, markAllRead, clearNotifications } from '../lib/actions'
import { cx } from '../lib/util'
import { ProjectEditor } from './ProjectEditor'
import { ProjectIcon } from './icons'
import { Menu, MenuItem, MenuSep, confirmDialog, toast, Spinner, promptDialog } from './ui'
import { Logo } from './Logo'
import { kv } from '../lib/kv'

function Item({ to, icon, label, count, end, onNav, danger }: { to: string; icon: ReactNode; label: string; count?: number; end?: boolean; onNav?: () => void; danger?: boolean }) {
  return <NavLink to={to} end={end} onClick={onNav} className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-2.5 h-8 text-[13.5px] transition-colors', isActive ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-100 hover:bg-ink-900')}>
    <span className="w-4 flex justify-center">{icon}</span><span className="flex-1 truncate">{label}</span>{!!count && <span className={cx('text-[11px] tabular-nums', danger ? 'text-red-400' : 'text-ink-500')}>{count}</span>}
  </NavLink>
}
function Group({ title, children, action, defaultOpen = true }: { title: string; children: ReactNode; action?: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(() => kv.get('dayflow:nav:' + title) !== '0')
  void defaultOpen
  return <div className="mt-5">
    <div className="flex items-center justify-between px-2.5 mb-1 group">
      <button className="flex items-center gap-1 text-[10.5px] uppercase tracking-[0.16em] text-ink-500 hover:text-ink-300" onClick={() => { setOpen(!open); kv.set('dayflow:nav:' + title, open ? '0' : '1') }} aria-expanded={open}>{title}{open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}</button>
      {action}
    </div>
    {open && <div className="space-y-0.5">{children}</div>}
  </div>
}

function Sidebar({ onNav }: { onNav?: () => void }) {
  const tasks = useData('tasks'), projects = useData('projects'), folders = useData('folders')
  const profile = useStore(s => s.profile)
  const today = useToday(); const nav = useNavigate()
  const [editor, setEditor] = useState<boolean>(false)
  const active = tasks.filter(t => !t.completed && !t.archived)
  const inbox = active.filter(t => !t.projectId && !t.parentId).length
  const dueToday = active.filter(t => t.dueDate && t.dueDate <= today).length
  const overdue = active.filter(t => t.dueDate && t.dueDate < today).length
  const visible = projects.filter(p => p.status !== 'archived').sort((a, b) => a.order - b.order)
  const fav = visible.filter(p => p.favorite)
  const pLink = (p: typeof projects[number]) => <NavLink key={p.id} to={`/project/${p.id}`} onClick={onNav} className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-2.5 h-8 text-[13.5px] transition-colors', isActive ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-100 hover:bg-ink-900')}>
    <span className="w-4 flex justify-center"><ProjectIcon name={p.icon} size={p.icon === 'circle' ? 8 : 14} color={p.color} /></span><span className="flex-1 truncate">{p.name}</span>
    <span className="text-[11px] text-ink-500 tabular-nums">{active.filter(t => t.projectId === p.id).length || ''}</span>
  </NavLink>
  return <nav className="flex flex-col h-full" aria-label="Main">
    <div className="px-4 pt-5 pb-3 flex items-center justify-between"><Logo /></div>
    <div className="px-3 flex gap-2">
      <button className="btn-primary flex-1 !h-9" onClick={() => { openQuickAdd({}); onNav?.() }} data-testid="sidebar-add"><Plus size={16} />Add task</button>
      <button className="btn-outline !px-2.5" onClick={() => { setPalette(true); onNav?.() }} aria-label="Search (Ctrl+K)" title="Search  ⌘K"><Search size={16} /></button>
    </div>
    <div className="flex-1 overflow-y-auto px-2 pb-4 mt-4">
      <div className="space-y-0.5">
        <Item to="/" end icon={<LayoutDashboard size={15} />} label="Dashboard" onNav={onNav} />
        <Item to="/inbox" icon={<Inbox size={15} />} label="Inbox" count={inbox} onNav={onNav} />
        <Item to="/today" icon={<CalendarCheck2 size={15} />} label="Today" count={dueToday} onNav={onNav} />
        <Item to="/upcoming" icon={<CalendarRange size={15} />} label="Upcoming" onNav={onNav} />
        <Item to="/calendar" icon={<CalendarDays size={15} />} label="Calendar" onNav={onNav} />
        <Item to="/filters" icon={<SlidersHorizontal size={15} />} label="Filters & Labels" onNav={onNav} />
      </div>
      <Group title="Tasks">
        <Item to="/overdue" icon={<AlertCircle size={15} />} label="Overdue" count={overdue} danger onNav={onNav} />
        <Item to="/all" icon={<ListTodo size={15} />} label="All tasks" onNav={onNav} />
        <Item to="/priorities" icon={<Flag size={15} />} label="Priorities" onNav={onNav} />
        <Item to="/completed" icon={<CheckCircle2 size={15} />} label="Completed" onNav={onNav} />
        <Item to="/activity" icon={<History size={15} />} label="Activity" onNav={onNav} />
      </Group>
      <Group title="Life">
        <Item to="/habits" icon={<Repeat2 size={15} />} label="Habits" onNav={onNav} />
        <Item to="/notes" icon={<NotebookPen size={15} />} label="Notes" onNav={onNav} />
        <Item to="/goals" icon={<Target size={15} />} label="Goals" onNav={onNav} />
        <Item to="/finance" icon={<Wallet size={15} />} label="Finance" onNav={onNav} />
      </Group>
      <Group title="Insight">
        <Item to="/analytics" icon={<BarChart3 size={15} />} label="Analytics" onNav={onNav} />
        <Item to="/assistant" icon={<Sparkles size={15} />} label="Assistant" onNav={onNav} />
        <Item to="/import" icon={<FileUp size={15} />} label="Import a file" onNav={onNav} />
      </Group>
      {fav.length > 0 && <Group title="Favorites">{fav.map(pLink)}</Group>}
      <Group title="Projects" action={<div className="flex"><button className="btn-icon !h-6 !w-6" onClick={async () => { const n = await promptDialog('New folder', '', 'e.g. Personal'); if (n) { createFolder(n); toast('Folder created') } }} aria-label="New folder" title="New folder"><FolderPlus size={13} /></button><button className="btn-icon !h-6 !w-6" onClick={() => setEditor(true)} aria-label="New project" title="New project" data-testid="new-project"><Plus size={14} /></button></div>}>
        {visible.filter(p => !p.folderId || !folders.some(f => f.id === p.folderId)).map(pLink)}
        {folders.sort((a, b) => a.order - b.order).map(f => <FolderGroup key={f.id} id={f.id} name={f.name}>{visible.filter(p => p.folderId === f.id).map(pLink)}</FolderGroup>)}
        <NavLink to="/projects" onClick={onNav} className="flex items-center gap-3 rounded-lg px-2.5 h-8 text-[12.5px] text-ink-500 hover:text-ink-100">Manage projects{projects.some(p => p.status === 'archived') && ` · ${projects.filter(p => p.status === 'archived').length} archived`}</NavLink>
      </Group>
    </div>
    <div className="border-t border-ink-800 p-2 flex items-center gap-1">
      <NavLink to="/settings" onClick={onNav} className="flex-1 flex items-center gap-2.5 rounded-lg px-2 h-10 hover:bg-ink-900 min-w-0">
        <span className="h-7 w-7 shrink-0 rounded-full bg-ink-700 flex items-center justify-center text-xs font-semibold text-ink-100">{(profile?.name || profile?.email || '?').slice(0, 1).toUpperCase()}</span>
        <span className="min-w-0"><span className="block text-[13px] text-ink-100 truncate">{profile?.name || 'Your profile'}</span><span className="block text-[11px] text-ink-500 truncate">Settings</span></span>
      </NavLink>
      <button className="btn-icon" onClick={async () => { if (await signOutFlow()) nav('/login') }} aria-label="Sign out" title="Sign out"><LogOut size={15} /></button>
    </div>
    {editor && <ProjectEditor onClose={() => setEditor(false)} onCreated={p => { nav(`/project/${p.id}`); onNav?.() }} />}
  </nav>
  void projectProgress
}
function FolderGroup({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return <div>
    <div className="flex items-center group rounded-lg hover:bg-ink-900">
      <button className="flex-1 flex items-center gap-3 px-2.5 h-8 text-[13.5px] text-ink-300" onClick={() => setOpen(!open)} aria-expanded={open}><FolderIcon size={14} className="text-ink-500" /><span className="flex-1 text-left truncate">{name}</span>{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</button>
      <Menu label="Folder actions" trigger={o => <button className="btn-icon !h-6 !w-6 md:opacity-0 group-hover:opacity-100" onClick={o} aria-label={`Folder ${name} actions`}><MoreHorizontal size={13} /></button>}>
        {c => <><MenuItem icon={<Pencil size={14} />} onClick={async () => { c(); const n = await promptDialog('Rename folder', name); if (n) renameFolder(id, n) }}>Rename</MenuItem><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); if (await confirmDialog({ title: `Delete folder “${name}”?`, body: 'Projects inside are kept and moved out of the folder.', confirm: 'Delete folder', danger: true })) { deleteFolder(id); toast('Folder deleted', { undo: true }) } }}>Delete folder</MenuItem></>}
      </Menu>
    </div>
    {open && <div className="pl-3 space-y-0.5">{children}</div>}
  </div>
}

function SyncBadge() {
  const s = useSyncStatus()
  const map = { local: { i: <HardDrive size={14} />, t: 'Local mode' }, offline: { i: <CloudOff size={14} />, t: 'Offline' }, syncing: { i: <RefreshCw size={14} className="animate-spin" />, t: 'Syncing' }, synced: { i: <Cloud size={14} />, t: 'Synced' }, error: { i: <CloudOff size={14} className="text-red-400" />, t: 'Sync issue' } }
  const m = map[s.state]
  return <Menu label="Sync status" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Sync: ${m.t}`} title={m.t}>{m.i}{s.pending > 0 && s.state !== 'local' && <span className="sr-only">{s.pending} pending</span>}</button>}>
    {() => <div className="p-3 w-72 text-sm">
      <div className="font-medium text-ink-50 flex items-center gap-2">{m.i}{m.t}</div>
      <div className="text-ink-400 text-xs mt-1.5 leading-relaxed">{s.state === 'local' ? 'Your data is saved in this browser and works offline. To sync across devices, connect a free Supabase project (see README).' : s.message || (s.lastSync ? `Last synced ${new Date(s.lastSync).toLocaleTimeString()}` : '')}</div>
      {s.state !== 'local' && <div className="text-xs text-ink-500 mt-1">{s.pending} change{s.pending === 1 ? '' : 's'} waiting to upload</div>}
      {storageError && <div className="text-xs text-red-400 mt-2">{storageError}</div>}
      {s.state !== 'local' && <button className="btn-outline !h-8 w-full mt-3" onClick={() => syncNow()}>Sync now</button>}
    </div>}
  </Menu>
}
function NotificationsBell() {
  const ns = useData('notifications'); const unread = ns.filter(n => !n.read).length
  const sorted = [...ns].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30)
  return <Menu label="Notifications" trigger={o => <button className="btn-icon relative" onClick={() => { o() }} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}><Bell size={15} />{unread > 0 && <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-accent" />}</button>}>
    {close => <div className="w-80 max-w-[90vw]">
      <div className="flex items-center justify-between px-3 py-2"><span className="text-sm font-medium text-ink-50">Notifications</span><div className="flex gap-1">{unread > 0 && <button className="text-xs text-ink-400 hover:text-ink-100" onClick={() => markAllRead()}>Mark read</button>}{ns.length > 0 && <button className="text-xs text-ink-400 hover:text-ink-100 ml-2" onClick={() => { clearNotifications(); close() }}>Clear</button>}</div></div>
      <div className="max-h-80 overflow-y-auto">{sorted.length === 0 ? <div className="px-3 py-6 text-center text-xs text-ink-500">No notifications. Reminders you set will appear here.</div> : sorted.map(n => <div key={n.id} className={cx('px-3 py-2 border-t border-ink-800', !n.read && 'bg-ink-800/40')}><div className="text-sm text-ink-100">{n.title}</div><div className="text-xs text-ink-500">{n.body} · {new Date(n.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</div></div>)}</div>
    </div>}
  </Menu>
}

export function Layout() {
  const [drawer, setDrawer] = useState(false)
  const loc = useLocation(); const nav = useNavigate()
  useEffect(() => setDrawer(false), [loc.pathname])
  const tabs = [{ to: '/today', i: <CalendarCheck2 size={20} />, l: 'Today' }, { to: '/inbox', i: <Inbox size={20} />, l: 'Inbox' }, { to: '', i: <Plus size={22} />, l: 'Add' }, { to: '/calendar', i: <CalendarDays size={20} />, l: 'Calendar' }]
  return <div className="h-full flex">
    <aside className="hidden md:flex w-[268px] shrink-0 border-r border-ink-800 bg-ink-950 flex-col"><Sidebar /></aside>
    {drawer && <div className="md:hidden fixed inset-0 z-40"><div className="absolute inset-0 bg-black/70" onClick={() => setDrawer(false)} /><aside className="absolute left-0 top-0 bottom-0 w-[86%] max-w-[320px] bg-ink-950 border-r border-ink-800 anim-rise"><button className="btn-icon absolute right-3 top-4 z-10" onClick={() => setDrawer(false)} aria-label="Close menu"><X size={18} /></button><Sidebar onNav={() => setDrawer(false)} /></aside></div>}
    <div className="flex-1 min-w-0 flex flex-col">
      <header className="h-14 shrink-0 flex items-center justify-between gap-2 px-3 md:px-6 border-b border-ink-800/60 bg-ink-950/80 backdrop-blur sticky top-0 z-30">
        <div className="flex items-center gap-2"><button className="btn-icon md:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><MenuIcon size={18} /></button><div className="md:hidden"><Logo small /></div>
          <button className="hidden md:flex items-center gap-2 h-8 px-3 rounded-lg border border-ink-800 text-ink-500 text-sm hover:border-ink-600 w-72" onClick={() => setPalette(true)}><Search size={14} />Search or run a command…<span className="ml-auto kbd">⌘K</span></button></div>
        <div className="flex items-center gap-1"><button className="btn-icon md:hidden" onClick={() => setPalette(true)} aria-label="Search"><Search size={16} /></button><SyncBadge /><NotificationsBell /><button className="btn-icon" onClick={() => nav('/settings')} aria-label="Settings"><Settings size={15} /></button></div>
      </header>
      <main className="flex-1 overflow-y-auto outline-none" id="main" tabIndex={-1}><div className="max-w-[1100px] mx-auto px-4 md:px-8 py-6 md:py-8 pb-28 md:pb-12"><Suspense fallback={<div className="py-24 flex justify-center"><Spinner size={20} /></div>}><Outlet /></Suspense></div></main>
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-ink-800 bg-ink-950/95 backdrop-blur safe-b" aria-label="Mobile">
        <div className="grid grid-cols-5 h-16">
          {tabs.map(t => t.to ? <NavLink key={t.l} to={t.to} className={({ isActive }) => cx('flex flex-col items-center justify-center gap-0.5 text-[10px]', isActive ? 'text-ink-50' : 'text-ink-500')}>{t.i}{t.l}</NavLink>
            : <button key="add" className="flex items-center justify-center" onClick={() => openQuickAdd({})} aria-label="Add task" data-testid="mobile-add"><span className="h-11 w-11 rounded-full bg-ink-50 text-ink-950 flex items-center justify-center shadow-lg">{t.i}</span></button>)}
          <button className="flex flex-col items-center justify-center gap-0.5 text-[10px] text-ink-500" onClick={() => setDrawer(true)}><MenuIcon size={20} />More</button>
        </div>
      </nav>
    </div>
  </div>
}
export { Star }
