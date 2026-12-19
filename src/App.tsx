import { useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth, initAuth } from './lib/auth'
import { usePrefs, useStore } from './lib/store'
import { startSync } from './lib/sync'
import { startReminders } from './lib/notify'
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
const SearchPage = lazy(() => import('./pages/SearchPage').then(m => ({ default: m.SearchPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })))
import { LoginPage, SignupPage, ForgotPage, ResetPage } from './pages/AuthPages'
import { Onboarding } from './pages/Onboarding'
import { Logo } from './components/Logo'

initAuth()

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
    const a = startSync(), b = startReminders()
    // Warm every page chunk after load so the service worker caches them for offline use.
    const t = setTimeout(() => { for (const f of [() => import('./pages/CalendarPage'), () => import('./pages/HabitsPage'), () => import('./pages/NotesPage'), () => import('./pages/GoalsPage'), () => import('./pages/FinancePage'), () => import('./pages/AnalyticsPage'), () => import('./pages/AssistantPage'), () => import('./pages/SearchPage'), () => import('./pages/SettingsPage')]) f().catch(() => {}) }, 2500)
    return () => { a(); b(); clearTimeout(t) }
  }, []); return null
}

function Private({ children }: { children: JSX.Element }) {
  const s = useAuth(); const loc = useLocation(); const onboarded = useStore(st => st.prefs.onboarded)
  if (s === 'loading') return <div className="h-full flex flex-col gap-6 items-center justify-center"><Logo /><Spinner size={20} /></div>
  if (s === 'signedOut') return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (!onboarded && loc.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />
  return children
}
function Public({ children }: { children: JSX.Element }) {
  const s = useAuth()
  if (s === 'loading') return <div className="h-full flex items-center justify-center"><Spinner size={20} /></div>
  return s === 'signedIn' ? <Navigate to="/" replace /> : children
}

export default function App() {
  return <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}><ToastHost><Theme />
    <Routes>
      <Route path="/login" element={<Public><LoginPage /></Public>} />
      <Route path="/signup" element={<Public><SignupPage /></Public>} />
      <Route path="/forgot" element={<Public><ForgotPage /></Public>} />
      <Route path="/reset" element={<ResetPage />} />
      <Route path="/onboarding" element={<Private><Onboarding /></Private>} />
      <Route element={<Private><><Engines /><Layout /><QuickAddModal /><TaskDetailModal /><CommandPalette /><EventEditorHost /></></Private>}>
        <Route index element={<Dashboard />} />
        <Route path="inbox" element={<InboxPage />} /><Route path="today" element={<TodayPage />} /><Route path="upcoming" element={<UpcomingPage />} />
        <Route path="overdue" element={<OverduePage />} /><Route path="all" element={<AllTasksPage />} /><Route path="priorities" element={<PrioritiesPage />} /><Route path="completed" element={<CompletedPage />} />
        <Route path="project/:id" element={<ProjectPage />} /><Route path="projects" element={<ProjectsManagePage />} />
        <Route path="filters" element={<FiltersPage />} /><Route path="filters/:id" element={<FilterPage />} /><Route path="label/:id" element={<LabelPage />} />
        <Route path="calendar" element={<CalendarPage />} /><Route path="habits" element={<HabitsPage />} /><Route path="notes" element={<NotesPage />} /><Route path="goals" element={<GoalsPage />} /><Route path="finance" element={<FinancePage />} />
        <Route path="analytics" element={<AnalyticsPage />} /><Route path="assistant" element={<AssistantPage />} /><Route path="search" element={<SearchPage />} /><Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    <ConfirmHost />
  </ToastHost></BrowserRouter>
}
