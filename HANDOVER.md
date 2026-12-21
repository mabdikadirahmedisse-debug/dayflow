# DAYFLOW — Project Handover

_Last updated: 2026-12-19. Written for whoever continues development (a person or another AI assistant)._
_This file contains no passwords, keys or tokens. Never add any._

**How to read this document.** Each status uses one of these words:

- **Verified**: checked by the automated tests listed in §4.3, or by a direct check described here.
- **Implemented**: the code exists and the build passes, but no automated test covers it.
- **Not verified**: the code exists, but it has never been run against the real service it needs.
- **Not done**: does not exist yet.

---

## Update 2026-12-20: cloud accounts and sync hardening (branch `claude/cloud-auth-sync`, not merged)

This update overrides anything below that disagrees with it.

- **Accounts:** cloud accounts are now mandatory. Device-only accounts exist only in development and tests
  (`npm run dev` or `VITE_ALLOW_LOCAL_MODE=true`). A build without valid Supabase settings shows a
  "temporarily unavailable" screen and never falls back to device-only accounts. The deploy workflow refuses
  to build without the variables, and every build refuses secret keys.
- **Database:** `supabase/migrations/20261220000000_cloud_hardening.sql` replaces `supabase/schema.sql`. The old
  v1 file is kept only as a test fixture. Status in the real Supabase project: **unknown, and nothing has been
  run**. `supabase/checks/verify.sql` is a read-only status check.
- **Sync fixes:**
  - newest edit wins, enforced by the database
  - future timestamps clamped
  - a 2-minute pull overlap
  - timestamps compared as instants
  - no resurrection of pending deletes
  - the first sign-in on a device downloads the account before onboarding
  - the settings and profile name share one timestamp
  - oversized records are held on the device
  - realtime is filtered by user
  - sign-out affects this device only, with an optional "remove data from this device"
- **Tests:**
  - `npm test`: unit tests, including multi-device simulations
  - `npm run test:db`: the migration in a throwaway local PostgreSQL with a Supabase stand-in
  - `tests/e2e.cjs`: the browser clock is now pinned to 2026-12-19, so the suite no longer depends on the date
  - `tests/e2e-config.cjs`: checks the unconfigured and cloud builds
- **Launch-readiness work:**
  - **Multiple tabs:** two open tabs now merge each other's changes and upload queues. A fresh edit is no
    longer lost or turned into a delete when the other tab saves.
  - **Queued edits:** an edit whose record no longer exists is dropped. It is no longer uploaded as a delete.
  - **Large backlogs:** big upload queues are sent in chunks of at most 200 rows and about 900 KB, until the
    queue is empty.
  - **Refused changes:** a change the server permanently refuses is set aside on the device instead of
    blocking everything else. Settings → Install & sync lists it with a Retry button. Network errors keep
    changes queued.
  - **Import:** importing a backup into another account creates new ids and updates the references.
    Importing the same file again adds nothing.
  - **Auth messages:** clear wording for
    - wrong password
    - unconfirmed email, with a "resend confirmation" option
    - an already registered email
    - rate limits
    - weak or reused passwords
    - network problems
  - **Expired links:** expired or used email links say so and offer a new link. `/reset` without a valid
    link never shows a password form.
  - **Spam protection:** a 60-second wait applies between resend and reset emails.
  - **Session ended:** an unexpected sign-out shows a notice.
  - **Password change:** changing a password requires the current one.
  - **Migration preflight:** the migration first checks that the existing tables are compatible. If they
    aren't, it stops with a clear message and changes nothing. Tables that are only missing columns get them
    added, and their rows are kept. Both cases are tested in `npm run test:db`.
- **Productivity features (later the same day):**
  - Multi-select with bulk complete, reschedule, priority, labels, move and delete. Each bulk action is one undo
    step.
  - A private activity history: a new `activity` collection, synced to the new `activity_log` table. If the
    migration was already run before this change, run it again to create that table (it is idempotent).
  - Restore deleted items from Activity for 30 days.
  - Project duplication with options.
  - Undo is now targeted and refuses to overwrite newer changes.
  - Tests: `tests/features.test.ts`, the new steps in `tests/e2e.cjs`, and `activity_log` checks in
    `tests/db/assertions.sql`.
- **Readiness review (same day):**
  - **Migration security:** it now replaces every existing policy, whatever its name. Before, a leftover
    permissive policy, such as a dashboard "read access for all users" template, would have exposed everyone's
    rows on an existing project. It also revokes PUBLIC grants and handles a FOR ALL TABLES realtime publication.
  - **Migration preflight:** it stops cleanly if a DAYFLOW table name is used by a view.
  - **Account deletion:** `dayflow_delete_account` deletes rows explicitly, so it works even without
    ON DELETE CASCADE.
  - **Database tests:** scenarios 5–7 in `tests/db/run.sh`.
  - **XSS fix:** the note HTML sanitizer let nested `<img onerror>` through, for example via a malicious
    import. It now rebuilds clean HTML, and `javascript:` task links are never rendered.
  - **Restore:** restoring now puts back the links a deletion removed, such as tasks moved to the Inbox with a
    deleted project, or a deleted label.
  - **Dangling references:** tasks whose project or section was deleted on another device are shown, not
    hidden. Moving into a deleted project is refused.
  - **Accessibility and performance:**
    - contrast: secondary text now meets WCAG AA
    - bulk bar buttons have labels
    - focus is kept when the bulk bar closes
    - each row only re-renders when its own selection changes
- **Still unverified:** everything that needs the real Supabase project (sign-up emails, password reset links,
  Google, realtime, `dayflow_delete_account` permissions on Supabase, real network sync).

---

## 1. What DAYFLOW is

DAYFLOW is a **free, all-in-one personal productivity web app**. Its tagline is *"Your entire life, organized in one place."*

It combines these areas in one app with one design:

- Task management at the level of Todoist. The owner calls this requirement *non-negotiable*.
- Calendar
- Habits
- Notes
- Goals
- Personal finance
- Analytics
- A rule-based productivity assistant

**The owner's binding rules.** These come from the original specification:

1. Every feature is free. No subscriptions, no premium locks, no payment details, ever.
2. No mandatory paid APIs or services. Never silently enable anything that could charge money. Before adding any service that *could* cost money, explain the cost and get the owner's approval. Prefer free alternatives.
3. No fake functionality, no fake data presented as real, no fake AI responses. Never pretend an AI operation happened.
4. Don't copy Todoist's branding, interface or assets.
5. Never put secret keys in frontend code. Use row-level security so users only see their own records.
6. The assistant must never silently delete tasks, change financial records or make significant changes without the user's confirmation.
7. Explain free-tier limitations honestly. Don't claim "Todoist-level" until the essential behaviours are implemented **and verified**.
8. No real financial information in demo data.

**The owner's goal now:** publish DAYFLOW so many people can use it for free and install it on their phones, without an app store.

---

## 2. What has been built so far

- A complete React + TypeScript single-page app: about 4,100 lines in `src/`.
- **Local mode** (the default) works fully offline in the browser. It was verified end to end.
- **Cloud mode** has its code written and a database schema prepared. It is **not verified**, because no Supabase project has been connected yet.
- Installable PWA: a manifest, a service worker, PNG icons and iOS meta tags.
- Test suites:
  - 12 unit tests (Vitest).
  - A 53-check end-to-end browser workflow (Playwright).
- A GitHub Actions workflow that tests, builds and deploys to GitHub Pages.

**Git history** (branch `main`, all pushed to GitHub):

| Commit | What it did |
|---|---|
| `75c129c` | DAYFLOW: free all-in-one productivity platform (initial complete app) |
| `dd31b3f` | Publish to GitHub Pages and support running under a sub-path |
| `15b8e3c` | Make DAYFLOW installable on phones (PNG icons, iOS meta tags) |

This handover document adds one more commit after these.

---

## 3. Architecture and technologies

| Layer | Choice |
|---|---|
| Build | Vite 8 (`npm run build` = `tsc --noEmit && vite build`) |
| UI | React 18, TypeScript (strict), Tailwind CSS 3, `lucide-react` icons |
| Routing | `react-router-dom` 6 `BrowserRouter`, with `basename` = `import.meta.env.BASE_URL` |
| Charts | `recharts` |
| Backend (optional) | Supabase (Postgres, Auth, Realtime) through `@supabase/supabase-js`, free tier only |
| Tests | Vitest (unit), Playwright (E2E, script `tests/e2e.cjs`) |
| Hosting | GitHub Pages through GitHub Actions (free) |

### 3.1 Data layer: local first (`src/lib/store.ts`)

- One in-memory state object. React reads it through `useSyncExternalStore` (the `useStore(selector)` hook).
- Each selector result is cached per (state, selector) pair. This fixed a bug where a stale value was returned.
- State is saved to `localStorage`, with writes debounced by 120 ms. The keys are scoped per user:
  - `dayflow:<userId>:data`, `:prefs`, `:outbox`, `:profile`, `:sync`, `:fired`
  - `dayflow:session` records the active user.
- Every change goes through a **transaction API** (`tx`/`Tx`). That API:
  - records undo information (an undo stack; toasts show an **Undo** button)
  - appends the changed records to an **outbox** for cloud sync.
- All domain changes live in `src/lib/actions.ts`. Read-side derivations live in `src/lib/selectors.ts`.

### 3.2 Two modes

| | Local mode (default) | Cloud mode (optional) |
|---|---|---|
| Turns on when | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are not set or are empty | Both variables are set at build time |
| Accounts | On the device. Passwords are hashed with PBKDF2-SHA256 (210k iterations) through WebCrypto. | Supabase Auth |
| Data | That browser only | Supabase Postgres with RLS, plus an offline local copy |
| Cross-device sync | No. Tabs on the same device stay in sync. | Yes (code written, **not verified**) |
| Email verification / reset | Not available. The UI explains why. | Through Supabase emails (**not verified**) |
| Google sign-in | Hidden | Shown when cloud mode is on. Needs the Google provider enabled in Supabase (**not verified**). |

`src/lib/supabase.ts` creates the client only when both variables are present. `CLOUD` tells the rest of the app which mode is active.

### 3.3 Sync design (`src/lib/sync.ts`) — not verified against a real Supabase

- **Push.** Outbox records are upserted, keyed by client-generated UUIDs, so a retry can't create a duplicate.
  - Habit check-ins use deterministic ids (`stableId(habitId:date)`). Two devices therefore can't double-count a day.
- **Deletes.** Each delete becomes a row with `deleted = true` (a tombstone), so other devices learn about it.
- **Pull.** Pulls page by a `synced_at` cursor that the server sets. A database trigger sets this column, so device clock skew doesn't matter.
- **Conflicts.** The last write wins per record, by `updated_at`.
- **When it runs:** on load, on reconnect, on window focus, about 1 s after edits, on Realtime notifications, and every 30 s.
- **Errors.** Quota and network errors keep the data local and retry later. The sidebar shows a sync badge.

### 3.4 Other engines

- **Natural-language parser** (`src/lib/nlp.ts`):
  - Understands dates, times, `p1`–`p4`, `#project`, `@label`, recurrence (`every …`, `every! …` = after completion), durations (`for 30m`) and `until <date>`.
  - Flags uncertain parses, for example `at 6` with no AM/PM, `3/4`, or an unknown `#project`. When it does, Quick Add shows a **review step** before saving.
- **Recurrence** (`src/lib/recur.ts`):
  - `nextDue` returns the first occurrence after max(due date, today).
  - Monthly dates are clamped to the end of the month, and the anchor day is kept.
  - `until` ends the series.
- **Filter query language** (`src/lib/filter.ts`):
  - Operators: `&`, `|`, `!` and parentheses.
  - Atoms: `today`, `overdue`, `7 days`, `no date`, `p1`…`p4`, `@label`, `#project`, `search:text`, `completed`, among others.
- **Time zones** (`src/lib/dates.ts`):
  - Dates are stored as `YYYY-MM-DD` strings and computed in the user's time zone.
  - `zonedToEpoch` and `convertZone` are built on `Intl`.
- **Reminders** (`src/lib/notify.ts`):
  - Ticks every 20 s while the app is open.
  - Uses the Notification API, through the service worker when one is registered.
  - Covers task reminders, events and habit reminders.
  - Reminders that were missed while the app was closed (up to 24 h) go to the in-app notification inbox.
- **Assistant** (`src/lib/assistant.ts`):
  - **Rule-based. It does not use AI and says so in the UI.**
  - Can summarize workload, flag approaching deadlines and overdue tasks, detect scheduling conflicts, plan the day into free time slots, break a project into steps, and create tasks from text.
  - Every change it proposes needs the user to press **Apply**.
- **PWA** (`public/sw.js`, cache version `dayflow-v3`):
  - Serves the app shell cache-first.
  - Navigation falls back to the cached shell when offline.
  - Every path is relative to the worker's scope, so the app works at `/` and under `/dayflow/`.
  - Route pages are lazy-loaded. Their chunks are pre-loaded after start-up so they also work offline.

---

## 4. Completed features

### 4.1 Feature status by area

Abbreviations: **E2E** = covered by the Playwright workflow in §4.3. **Unit** = covered by the Vitest suite.

**Accounts**

- Sign up, log in, log out (local): **Verified** (E2E)
- Account deletion and data export (JSON; CSV for some data): **Verified** (E2E: download plus full erase)
- Profile editing: **Implemented**
- Import of a JSON export: **Implemented**
- Supabase sign-up/login, email verification, password reset and Google sign-in: **Not verified**

**Onboarding**

- Asks for name, goals, working hours, time zone, first day of week, theme and life categories (which become projects). It can be skipped.
- Status: **Verified** (E2E)

**Dashboard**

- Shows: greeting and date, Today, Overdue, upcoming deadlines, calendar preview, project progress, habits, finance overview, goals, quick add and a productivity summary.
- Widgets can be shown, hidden and reordered (the "Customize" control).
- Status: **Verified** that it renders (E2E). Widget customization is **Implemented**.

**Quick Add**

- Opens from anywhere: `Q`, `Ctrl/Cmd+K`, the button, or the mobile bottom nav. Shows natural-language chips while you type.
- Status: **Verified** (E2E + Unit), including the review step for uncertain parses and protection against duplicate submits.

**Tasks**

- Fields: title, description, due date and time, duration, priority 1–4, project, section, labels, subtasks (nested), recurrence, multiple reminders, links (instead of file attachments), comments, completion, created and updated timestamps.
- Actions: create, edit, delete (with undo), complete, reopen, duplicate, archive, move between projects and sections, reorder, sort.
- Status: **Verified** (E2E):
  - completing plus undo
  - subtasks, comments, reminders and reorder inside the task detail
  - recurring tasks rolling forward
  - persistence after a refresh
- Duplicate and archive are **Implemented**.

**Views**

- Inbox, Today, Upcoming, Overdue, All, Priorities, Completed, custom Filters, Labels, and Projects (list/board/calendar/table).
- Status: **Verified** (E2E):
  - Today
  - Upcoming reacting to a date change
  - Completed history
  - all 4 project views sharing the same data
- The other list views are **Implemented**.

**Projects**

- Name, description, color, icon, start and target dates, status, progress, sections, folders. Unlimited projects.
- Deleting a project asks what to do with its tasks: move them to the Inbox, or delete them.
- Status: **Verified** (E2E: sections, views, moving tasks, safe delete). Folders are **Implemented**.

**Drag and drop**

- Uses native HTML5 drag and drop: reorder within lists, and move between board columns and sections.
- On touch screens, the task menu offers *Move to…*, *Move up/down* and date shortcuts instead.
- Status: **Verified** between board columns (E2E).

**Filters and labels**

- Saved filters use the query language. Labels can be created, edited, deleted and applied across projects.
- Status: **Verified** (E2E + Unit)

**Search**

- Global search across tasks, projects, notes, goals and habits, with date, priority, project, label and status filters. The command palette also searches.
- Status: **Verified** palette search (E2E). The search page is **Implemented**.

**Calendar**

- Day, week, month, year and agenda views. Events have start and end times, all-day option, recurrence, reminders and a time zone. Tasks with dates appear in the calendar. Events can be edited and deleted, and the calendar can be searched.
- Status: **Verified** that an event can be created in week view (E2E). The other views are **Implemented**.

**Reminders**

- Custom date and time, multiple per task, recurring, event and habit reminders, an in-app notification inbox, and a test-notification button.
- Status: **Implemented**. A reminder was added in E2E, but notification delivery was not tested end to end.

**Habits**

- Daily, weekly and custom schedules; check-ins; history; streaks; charts; a calendar heatmap; edit, pause and archive.
- Status: **Verified** creating and checking in (E2E). The rest is **Implemented**.

**Notes**

- Folders, tags, search, pinning, archiving, a rich-text editor (`contentEditable`, HTML sanitized), turning checklist lines into tasks, and links to projects and goals.
- Status: **Verified** (E2E: body saved, note converted to tasks)

**Goals**

- Daily, weekly, monthly, yearly and long-term goals, with description, target date, milestones, progress, related projects and status.
- Status: **Verified** that milestone progress reaches 50% (E2E)

**Finance**

- Income and expenses, categories, monthly budgets, history, a recorded balance with a disclaimer that it isn't a verified bank balance, savings goals, multiple currencies (totals are per currency, with no conversion), monthly summaries and charts. Records can be edited and deleted.
- Status: **Verified** (E2E: disclaimer shown, amount reflected)

**Assistant**

- Rule-based (see §3.4).
- Status: **Verified** (E2E: workload summary; tasks are created only after confirmation)

**Analytics**

- Tasks completed over time, trends, project progress, habit consistency, goal progress, monthly summary and finance summary. All figures come from real user data. Charts have a table view for accessibility.
- Status: **Verified** that it renders (E2E)

**Settings**

- Profile, language (English only), time zone, date format, first day of week, theme (dark/light/system), accent, dashboard widgets, notification preferences, privacy, export, account deletion.
- Status: **Implemented**

**Offline / PWA**

- Works offline after the first visit and can be installed.
- Status: **Verified**:
  - offline reload and offline task creation (E2E)
  - Chrome's DevTools-protocol installability check on a simulated Pixel 7 found zero problems at `/dayflow/`

**Mobile layout**

- A bottom navigation bar and touch-friendly menus.
- Status: **Verified** (E2E on a mobile viewport). It has not been tested on a real phone.

### 4.2 Design system

- A black-and-white "luxury" look, with dark (default) and light themes and one user-selectable accent color.
- Colors are CSS variables mapped to a Tailwind `ink` scale (`tailwind.config.js`, `src/index.css`).
- Shared UI building blocks are in `src/components/ui.tsx`:
  - Modal, Toast with Undo, `confirmDialog`, `promptDialog`
  - Menu, Segmented, Progress, StatTile, ColorDots, Check3
- `window.prompt` and `window.confirm` are never used.
- Charts follow one convention: a single series uses the accent color. Two-series charts use validated colors: dark theme `#338ced` / `#e76624`, light theme `#257de0` / `#f47230`.

### 4.3 Test results (last run on 2026-12-19)

- `npm test`: **12/12 passed.** Covers the NLP parser, recurrence, the filter language and time-zone conversion.
- `npm run build`: **passes.** TypeScript is clean. The main bundle is about 378 KB before gzip, and the route pages are split into separate chunks.
- `tests/e2e.cjs`:
  - **53/53 passed**, both at `/` and under the GitHub Pages sub-path `/dayflow/`.
  - The run at `/dayflow/` used a local server that mimics GitHub Pages, including the 404 fallback.
  - No JavaScript console errors.
  - The only console messages were "404 status" lines for deep-link page loads. That is the expected GitHub Pages fallback behaviour (see §10).
  - Several E2E date checks assume **today = 2026-12-19**. They will need updating on later dates (see §10).
- The same unit tests and the production build also **passed on GitHub's servers** in GitHub Actions (runs `50491731317` and `50493719482`).

---

## 5. Incomplete, or still needing development

1. **Not live.** GitHub Pages is not enabled yet (§7).
2. **Cloud mode not verified.** No Supabase project exists yet. The sync, Supabase auth, email verification, password reset, Google sign-in, RLS policies and Realtime have never run against a real backend. Expect to find bugs.
3. **Background push notifications.** Reminders fire only while DAYFLOW is open. Notifying a closed app needs Web Push with a push server: a free option would have to be chosen and approved first.
4. **File attachments.** Not implemented, to stay within free storage. Tasks support links instead. Supabase Storage (1 GB free) could be added later, with the owner's approval.
5. **Languages.** English only. There is no i18n framework yet.
6. **Google Calendar integration.** Not done. The specification marked it optional.
7. **Touch drag and drop.** Native HTML5 drag and drop doesn't work on touch screens. Menu actions replace it. A touch-capable drag-and-drop library would be an improvement.
8. **Pagination.** Lists render in full. This is fine for personal-scale data, but not tested with thousands of tasks.
9. **Real-device testing.** Not done on real iPhone or Android hardware yet.
10. **Accessibility audit.** Basics are in place (labels, ARIA roles, keyboard shortcuts, chart table views), but no formal audit has been done.
11. **Android APK.** Discussed as an optional free extra, through a TWA/Bubblewrap or Capacitor wrapper, shared outside Google Play. Not started.
12. **App stores.** Not planned. They cost money: Apple $99/year, Google Play $25 once. Only pursue them with the owner's explicit approval.

---

## 6. Repository

Repository: **https://github.com/mabdikadirahmedisse-debug/dayflow** — public, default branch `main`.

```
.github/workflows/deploy.yml   CI: npm ci → npm test → build (BASE_PATH=/<repo>/) → 404.html → deploy to Pages
public/                        icon.svg, icon-192.png, icon-512.png, icon-maskable-512.png,
                               apple-touch-icon.png, manifest.webmanifest, sw.js (service worker)
supabase/migrations/           Database setup (run 20261220000000_cloud_hardening.sql); supabase/checks/verify.sql is read-only
src/main.tsx                   Entry; registers the service worker in production builds
src/App.tsx                    Routes (lazy-loaded pages), theme, background engines (sync, reminders)
src/index.css                  Tailwind layers + design tokens (CSS variables)
src/lib/
  types.ts                     All entity types, COLLECTIONS list, Prefs, Profile
  store.ts                     State store, persistence, tx/undo, outbox
  actions.ts                   All mutations (tasks, projects, habits, notes, finance, …), export/import
  selectors.ts                 Derived views (today, upcoming, progress, stats)
  nlp.ts / recur.ts / filter.ts / dates.ts   Parser, recurrence, filter language, time zones
  auth.ts / supabase.ts / sync.ts            Local + Supabase auth, client, sync engine
  notify.ts                    Reminder engine + notifications
  assistant.ts                 Rule-based assistant
  calendar.ts / ui.ts / util.ts              Calendar helpers, UI state, utilities (uid, sanitizeHtml, fmtMoney)
src/components/                Layout (sidebar, mobile nav), QuickAdd, TaskItem, TaskViews (list/board/
                               calendar/table), TaskDetail, ProjectEditor, EventEditor, RecurrenceEditor,
                               MoveDialog, CommandPalette, charts, ui primitives, icons, Logo
src/pages/                     Dashboard, TaskPages (inbox/today/upcoming/…/filters/labels/projects),
                               CalendarPage, HabitsPage, NotesPage, GoalsPage, FinancePage,
                               AnalyticsPage, AssistantPage, SearchPage, SettingsPage, AuthPages, Onboarding
tests/logic.test.ts            Vitest unit tests
tests/e2e.cjs                  Playwright E2E workflow (URL from DAYFLOW_URL, default http://localhost:4173)
.env.example                   Names of the two optional public Supabase variables (no values)
README.md                      Setup, modes, sync design, NLP examples, honest limitations, publishing
HANDOVER.md                    This file
```

**Run locally:**

```bash
npm install
npm run dev                         # http://localhost:5173
npm test
npm run build && npm run preview    # http://localhost:4173
npm run e2e                         # needs preview running; Playwright + Chromium installed
BASE_PATH=/dayflow/ npm run build   # build for the GitHub Pages sub-path
```

---

## 7. GitHub Pages deployment status

- **Not live yet.** The GitHub API reports `has_pages: false` for the repository.
- The planned address is **https://mabdikadirahmedisse-debug.github.io/dayflow/**
- Both workflow runs (`50491731317` and `50493719482`) **failed only at `actions/configure-pages`**, with "Get Pages site failed … Not Found". That error means Pages isn't enabled. Checkout, `npm ci`, tests and the build **all succeeded**.
- **Fix (repository owner only):**
  1. Open https://github.com/mabdikadirahmedisse-debug/dayflow/settings/pages
  2. Under **Build and deployment → Source**, choose **GitHub Actions**.
  3. Re-run the workflow: Actions tab → "Deploy to GitHub Pages" → **Run workflow** (or re-run the last run), or push any commit.
- The live site has **not** yet been opened and checked, because it doesn't exist yet. After the first successful deploy, check:
  - The home page loads.
  - A deep link such as `/dayflow/today` works after a refresh.
  - The app works offline after one visit.
  - It installs on Android (Chrome) and iPhone (Safari → Share → Add to Home Screen).

---

## 8. Is it ready for GitHub Actions deployment?

**Yes, with one exception: the Pages setting from §7 must be switched on.** Everything else is in place:

- `.github/workflows/deploy.yml`:
  - Runs on every push to `main`, and can be started manually (`workflow_dispatch`).
  - Has the permissions `contents: read`, `pages: write` and `id-token: write`. Concurrency group: `pages`.
  - Steps: Node 22 → `npm ci` → `npm test` → `npm run build` with `BASE_PATH=/<repo-name>/` → copy `index.html` to `404.html` → `configure-pages@v5` → `upload-pages-artifact@v3` → `deploy-pages@v4`.
  - Passes `vars.VITE_SUPABASE_URL` and `vars.VITE_SUPABASE_ANON_KEY` to the build. These are repository **variables**, not secrets, because both values are public by design. When they're empty, the build runs in local mode.
- The app handles the sub-path correctly: the `vite base` setting, the router `basename`, a service worker scoped to itself, a relative manifest, icons, and auth redirect URLs that use `BASE_URL`.
- The repository is **public**. GitHub Pages is free only for public repositories on free accounts.
- One harmless warning: GitHub notes that the v4/v5 actions target Node 20 and are forced onto Node 24. It doesn't break anything. The action versions can be bumped later.

---

## 9. Supabase integration status

**Done in code:**

- `supabase/migrations/20261220000000_cloud_hardening.sql` (`supabase/schema.sql` only points to it):
  - A `preferences` table (one row per user).
  - One table per collection: `tasks, projects, project_folders, project_sections, labels, saved_filters, task_completions, events, habits, habit_completions, note_folders, notes, budget_categories, finance_transactions, budgets, savings_goals, goals, notifications, activity_log`.
  - Each table has `id uuid` primary key, `user_id` (default `auth.uid()`), `data jsonb`, `deleted`, `updated_at`, and `synced_at` (set by the guard trigger).
  - **RLS** is enabled on every table, with "own rows" select/insert/update policies (`auth.uid() = user_id`).
  - The tables are added to the `supabase_realtime` publication.
  - `dayflow_delete_account()` is a `SECURITY DEFINER` function, so users can delete their own account.
  - v1's broken `profiles` view is removed only if it exactly matches v1's.
  - Design note: subtasks and task–label links are stored inside the task JSON (`parentId`, `labelIds`) rather than in separate relationship tables.
- Client and sync code: `src/lib/supabase.ts`, `src/lib/auth.ts`, `src/lib/sync.ts`.

**Remaining, in order:**

1. The owner creates a free Supabase project at https://supabase.com: Free plan, no card. **The database password stays with the owner. Never paste it into chat or code.**
2. Apply `supabase/migrations/20261220000000_cloud_hardening.sql`: preferably with the approval-gated workflow `.github/workflows/supabase-migrate.yml` (settings in "Database migration workflow" below), or in the Supabase **SQL Editor**.
3. Get the **Project URL** and the **anon public key** from Project Settings → API. Never use the **service_role** key anywhere in this project.
4. In GitHub, open Settings → Secrets and variables → Actions → **Variables** tab, and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Re-run the deploy workflow.
5. In Supabase, open Authentication → URL Configuration:
   - Site URL: `https://mabdikadirahmedisse-debug.github.io/dayflow/`
   - Add the same URL, plus `…/dayflow/reset`, to the Redirect URLs.
6. Optional: enable Google under Authentication → Providers. This needs a free Google Cloud OAuth client.
7. **Test cloud mode end to end on two devices**:
   - sign up and verify the email
   - log in and reset the password
   - create, edit and delete on device A, and check it appears on device B
   - offline edits sync after reconnecting
   - another user can't see the data (RLS)
   - deleting the account works
8. Fix the bugs these tests find. Expect some, because this path has never run.

**Free-tier facts to tell users honestly:**

- The free plan has about 500 MB of database storage and 50,000 monthly active users.
- Supabase **pauses projects after 7 days without activity**. The owner restores them from the dashboard.
- Auth emails on the default free email service are rate-limited.
- Check Supabase's current terms, because limits change.

---

## 10. Known bugs, limitations and technical problems

- **GitHub Pages deep links return HTTP 404 status.** GitHub Pages can't rewrite URLs, so `404.html` (a copy of the app) is served for paths like `/dayflow/today`. The app loads correctly, but the status code is 404. This is harmless for users and bad for search-engine indexing. The service worker caches only successful responses.
- **E2E tests depend on the date.** Some assertions in `tests/e2e.cjs` assume today is 2026-12-19. Make the script freeze the clock, for example with Playwright's `page.clock`, or compute the expected dates.
- **Local mode is per browser.** Clearing browser data deletes local-mode data. Users should export it regularly, or use cloud mode.
- **Reminders** need the app to be open (as a tab or installed). iOS needs iOS 16.4+ and a Home Screen install for notifications.
- **Finance**: totals are per currency, with no exchange-rate conversion and no bank connections, by design.
- **Assistant**: rule-based, not AI. Adding a free AI option would need the owner's approval, honest labelling, and no secret keys in the frontend. That means a server-side proxy, such as a Supabase Edge Function.
- **Bugs fixed during development** (for context):
  - The `useStore` hook returned stale values when only the selector changed. Fixed with per-selector caching.
  - The event editor refused a start time after the old end time. Fixed: the end time now follows the start time and keeps the duration.
- **Open bugs:** none known in local mode as of the last test run. Cloud mode is untested (§9).
- **Session environment note (not an app bug):** the previous assistant's sandbox couldn't reach `*.github.io` or change repository settings. That's why the owner must enable Pages themselves.

---

## 11. Agreed design decisions

- **Free only.** No paid tiers or locks, no card details. App stores are not pursued unless the owner explicitly approves the cost.
- **Distribution:** a free PWA on GitHub Pages, installed with "Add to Home Screen" on iPhone (Safari) and "Install app" on Android (Chrome). An Android APK outside Google Play is a possible free extra, not started.
- **Local first, cloud optional.** The app must work fully without any backend. Supabase free tier is added only when the owner sets it up.
- **Visual identity:** black-and-white luxury, dark by default, one accent color, original branding (the "D" logo in `public/icon.svg`). Nothing copied from Todoist.
- **Honesty in the UI:**
  - The assistant is labelled rule-based.
  - The finance balance carries a disclaimer.
  - The UI explains features that are unavailable, such as email reset in local mode, instead of faking them.
  - No sample data is presented as real.
- **Safety:**
  - Destructive actions need confirmation or offer undo.
  - Deleting a project asks what happens to its tasks.
  - The assistant needs **Apply** before any change.
- **Security:** only the public anon key in the frontend, RLS on every table, user HTML sanitized, local passwords hashed with PBKDF2.
- **Touch:** menu alternatives replace drag and drop on touch screens.
- **Time zones:** every date calculation uses the user's chosen time zone.

---

## 12. Next steps, in order

1. **Owner:** enable GitHub Pages: Settings → Pages → Source → **GitHub Actions** (§7).
2. Re-run the "Deploy to GitHub Pages" workflow and confirm it succeeds.
3. Open https://mabdikadirahmedisse-debug.github.io/dayflow/ and check:
   - it loads
   - a deep link works after a refresh
   - it works offline after one visit
   - the PWA installs on a real Android phone and a real iPhone
4. Fix anything found in step 3.
5. Make the E2E tests independent of the date (freeze the clock) so they keep passing after 2026-12-19. Optionally, add `npm run e2e` to CI.
6. **Owner:** create the free Supabase project. Then follow §9, steps 2–6. Keys go into GitHub repository **Variables**, never into chat or code.
7. Verify cloud mode end to end (§9, step 7) and fix the bugs found.
8. Update the README "Honest limitations" section with the verified results. Only then describe sync as working.
9. Test on real devices (iPhone Safari, Android Chrome, a tablet), and do an accessibility pass: keyboard, screen reader, contrast.
10. Optional improvements, each needing the owner's approval if it involves any service:
    - touch drag and drop
    - free Web Push for closed-app reminders
    - attachments through Supabase Storage
    - translations
    - an Android APK (TWA)
    - bumping the GitHub Actions versions

## Database migration workflow (approval-gated; off until the owner turns it on)

Step-by-step, beginner-friendly instructions: **`docs/connect-supabase.md`**.

`.github/workflows/supabase-migrate.yml` applies the migration without pasting SQL. Nothing in it runs until
the owner makes these settings. Claude never sees or handles the password.

**Jobs.** Every job checks out the run's exact commit.
1. **plan:** no secret, no approval, no database access.
   - Refuses commits that are not on `claude/cloud-auth-sync` or `main`.
   - Refuses SQL files whose SHA-256 differs from the fingerprints pinned in the workflow.
   - Rehearses the migration on a throwaway local PostgreSQL.
   - Writes the commit, the fingerprints and the full migration to the run summary.
2. **check (approval 1):** the secret is released only after approval.
   - `.github/scripts/db-guard.sh` re-checks the commit and fingerprints, and refuses connection strings with options, more than one host, or a non-Supabase host.
   - The connection uses `sslmode=verify-full`.
   - Runs `verify.sql`, which refuses to run outside a read-only transaction.
3. **apply (approval 2):** the same re-checks, then the migration as one transaction, then `verify.sql` again.
   - The migration sets a 10 s lock limit and a 5 min statement limit itself.
   - Any error or timeout rolls everything back.

**Settings (owner only).**
- **Environments → New environment `supabase-production`:**
  - Required reviewers: the owner.
  - Prevent self-review: off (otherwise a sole owner can't approve).
  - Allow administrators to bypass: off.
  - Deployment branches and tags: Selected → tag rule `db-migrate-*` only.
  - Environment secret `SUPABASE_DB_URL`: the Session pooler string from Supabase → Connect, without any `?options`. Never a repository secret.
  - Optional environment variable `SUPABASE_SSL_ROOT_CERT`: Supabase's public CA certificate (PEM) from Database settings → SSL. Without it, the runner's system CA list is used.
- **Rules → Rulesets → New tag ruleset:**
  - Target `db-migrate-*`.
  - Restrict creations, updates and deletions.
  - Bypass: Repository admin.
- **Actions → General:**
  - Workflow permissions: read repository contents.
  - Do not let Actions create or approve pull requests.
  - Require approval for outside contributors.
- **Variables:** `DAYFLOW_DB_AUTOMATION=on`, only while a migration is planned.
- **Before and after a run:** reset the database password in Supabase. Afterwards, delete the secret and set the variable to `off`.

**Approving.**
- Approve **check** only if the run summary's commit and fingerprints match the reviewed ones.
- Approve **apply** only after reading the check output.

**Function names.** The migration creates only `dayflow_guard_preferences()`, `dayflow_guard_row()` and
`dayflow_delete_account()`.
- Each is marked with a `DAYFLOW-managed` comment.
- It stops if a function with one of those names exists that DAYFLOW did not create.
- v1's `delete_my_account()` and `touch_synced_at()` are left untouched.
- The app now calls `dayflow_delete_account`, so account deletion requires this migration.

