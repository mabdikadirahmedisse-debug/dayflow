import { useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, MemoryRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth, initAuth, signOut, isRecoverySession } from './lib/auth'
import { usePrefs, useStore } from './lib/store'
import { useBootState, bootstrap } from './lib/sync'
import { startReminders } from './lib/notify'
import { startActivityLog, pruneActivity } from './lib/activity'
import { BulkBar } from './components/Selection'
import { Layout } from './components/Layout'
import { ToastHost, ConfirmHost, Spinner } from './components/ui'
import { QuickAddModal } from './components/QuickAdd'
import { TaskDetailModal } from './components/TaskDetail'
import { CommandPalette } from './components/CommandPalette'
import { EventEditorHost } from './components/EventEditor'
import { Dashboard } from './pages/Dashboard'
import { InboxPage, TodayPage, UpcomingPage, OverduePage, AllTasksPage, PrioritiesPage, CompletedPage, ProjectPage, ProjectsManagePage, FiltersPage, FilterPage, LabelPage } from './pages/TaskPages'
const CalendarPage = lazy(() => import('./pages/CalendarPage').then(m => ({ default: m.CalendarPage })))
const HabitsPage = lazy(() => import('./pages/HabitsPage').then(m => ({ default: m.HabitsPage })))
const NotesPage = lazy(() => import('./pages/NotesPage').then(m => ({ default: m.NotesPage })))
const GoalsPage = lazy(() => import('./pages/GoalsPage').then(m => ({ default: m.GoalsPage })))
const FinancePage = lazy(() => import('./pages/FinancePage').then(m => ({ default: m.FinancePage })))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage })))
const AssistantPage = lazy(() => import('./pages/AssistantPage').then(m => ({ default: m.AssistantPage })))
const ImportPage = lazy(() => import('./pages/ImportPage').then(m => ({ default: m.ImportPage })))
const SearchPage = lazy(() => import('./pages/SearchPage').then(m => ({ default: m.SearchPage })))
const ActivityPage = lazy(() => import('./pages/ActivityPage').then(m => ({ default: m.ActivityPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })))
import { LoginPage, SignupPage, ForgotPage, ResetPage, NotConnectedPage } from './pages/AuthPages'
import { Onboarding } from './pages/Onboarding'
import { Logo } from './components/Logo'

initAuth()
startActivityLog()

function Theme() {
  const p = usePrefs()
  useEffect(() => {
    const apply = () => {
      const dark = p.theme === 'dark' || (p.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
      const el = document.documentElement; el.classList.toggle('dark', dark); el.classList.toggle('light', !dark); el.dataset.accent = p.accent
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#080808' : '#f7f6f4')
    }
    apply(); const mq = matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', apply); return () => mq.removeEventListener('change', apply)
  }, [p.theme, p.accent])
  return null
}
function Engines() {
  useEffect(() => {
    // Cloud sync is tied to the signed-in session (src/lib/auth.ts), not to a page.
    const b = startReminders()
    try { pruneActivity() } catch (e) { console.error(e) }
    // Warm every page chunk after load so the service worker caches them for offline use.
    const t = setTimeout(() => { for (const f of [() => import('./pages/CalendarPage'), () => import('./pages/HabitsPage'), () => import('./pages/NotesPage'), () => import('./pages/GoalsPage'), () => import('./pages/FinancePage'), () => import('./pages/AnalyticsPage'), () => import('./pages/AssistantPage'), () => import('./pages/SearchPage'), () => import('./pages/SettingsPage'), () => import('./pages/ActivityPage')]) f().catch(() => {}) }, 2500)
    return () => { b(); clearTimeout(t) }
  }, []); return null
}

const Splash = ({ children }: { children?: JSX.Element }) => <div className="h-full flex flex-col gap-6 items-center justify-center p-6 text-center"><Logo />{children ?? <Spinner size={20} />}</div>

/** First sign-in on a device: wait until the account has been downloaded before showing onboarding or
 *  the app, so a new device can't create duplicate projects or overwrite settings with defaults. */
function BootGate({ children }: { children: JSX.Element }) {
  const b = useBootState()
  if (b.state === 'ready') return children
  if (b.state === 'loading') return <Splash><div className="flex flex-col items-center gap-3" data-testid="boot-loading"><Spinner size={20} /><p className="text-sm text-ink-400">Loading your account…</p></div></Splash>
  return <Splash><div className="max-w-sm space-y-4" data-testid="boot-blocked">
    <p className="text-sm text-ink-300">{b.message}</p>
    <div className="flex gap-2 justify-center"><button className="btn-primary" onClick={() => { void bootstrap() }}>Try again</button><button className="btn-ghost" onClick={() => { void signOut() }}>Sign out</button></div>
  </div></Splash>
}
function Private({ children }: { children: JSX.Element }) {
  const s = useAuth(); const loc = useLocation(); const onboarded = useStore(st => st.prefs.onboarded)
  if (s === 'loading') return <Splash />
  if (s === 'unconfigured') return <NotConnectedPage />
  if (s === 'signedOut') return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return <BootGate>{!onboarded && loc.pathname !== '/onboarding' ? <Navigate to="/onboarding" replace /> : children}</BootGate>
}
function Public({ children }: { children: JSX.Element }) {
  const s = useAuth()
  if (s === 'loading') return <div className="h-full flex items-center justify-center"><Spinner size={20} /></div>
  if (s === 'unconfigured') return <NotConnectedPage />
  return s === 'signedIn' ? <Navigate to={isRecoverySession() ? '/reset' : '/'} replace /> : children
}

function ResetGuard() { return useAuth() === 'unconfigured' ? <NotConnectedPage /> : <ResetPage /> }

export default function App() {
  return <Router><ToastHost><Theme />
    <Routes>
      <Route path="/login" element={<Public><LoginPage /></Public>} />
      <Route path="/signup" element={<Public><SignupPage /></Public>} />
      <Route path="/forgot" element={<Public><ForgotPage /></Public>} />
      <Route path="/reset" element={<ResetGuard />} />
      <Route path="/onboarding" element={<Private><Onboarding /></Private>} />
      <Route element={<Private><><Engines /><Layout /><BulkBar /><QuickAddModal /><TaskDetailModal /><CommandPalette /><EventEditorHost /></></Private>}>
        <Route index element={<Dashboard />} />
        <Route path="inbox" element={<InboxPage />} /><Route path="today" element={<TodayPage />} /><Route path="upcoming" element={<UpcomingPage />} />
        <Route path="overdue" element={<OverduePage />} /><Route path="all" element={<AllTasksPage />} /><Route path="priorities" element={<PrioritiesPage />} /><Route path="completed" element={<CompletedPage />} />
        <Route path="project/:id" element={<ProjectPage />} /><Route path="projects" element={<ProjectsManagePage />} />
        <Route path="filters" element={<FiltersPage />} /><Route path="filters/:id" element={<FilterPage />} /><Route path="label/:id" element={<LabelPage />} />
        <Route path="calendar" element={<CalendarPage />} /><Route path="habits" element={<HabitsPage />} /><Route path="notes" element={<NotesPage />} /><Route path="goals" element={<GoalsPage />} /><Route path="finance" element={<FinancePage />} />
        <Route path="analytics" element={<AnalyticsPage />} /><Route path="assistant" element={<AssistantPage />} /><Route path="import" element={<ImportPage />} /><Route path="search" element={<SearchPage />} /><Route path="settings" element={<SettingsPage />} /><Route path="activity" element={<ActivityPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    <ConfirmHost />
  </ToastHost></Router>
}
/** Preview builds (VITE_PREVIEW=true) are hosted inside another page, where the address bar can't carry
 *  DAYFLOW's own paths, so they keep navigation in memory. Everything else uses real URLs. */
function Router({ children }: { children: JSX.Element }) {
  return import.meta.env.VITE_PREVIEW === 'true'
    ? <MemoryRouter>{children}</MemoryRouter>
    : <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>{children}</BrowserRouter>
}
