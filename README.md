# DAYFLOW

**Your entire life, organized in one place.**

DAYFLOW is a free, offline-capable productivity platform with cloud accounts: tasks & projects, calendar, habits, notes, goals,
personal finance, analytics and a rule-based assistant. **Every feature is free.** There is no paid plan,
no paywall and no payment field anywhere in the app.

Stack: React 18 · TypeScript · Tailwind CSS · Vite · Recharts · lucide-react · Supabase (free tier) for accounts and sync.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173 (development: device-only test accounts unless Supabase is configured)
npm test             # unit tests: parser, recurrence, filters, time zones, config checks, multi-device sync
npm run test:db      # database migration tests in a throwaway local PostgreSQL (never touches Supabase)
npm run build        # type-check + production bundle (see "Builds" below)
npm run e2e          # browser workflow; needs a build made with VITE_ALLOW_LOCAL_MODE=true being served
```

## Accounts and data

The public site **requires a cloud account** (Supabase Auth: email + password, email verification,
password reset, optional Google). Every change is saved on the device first, so the app keeps working
offline, and is then synced to the account's private cloud database.

| Build | What users get |
|---|---|
| Public (deploy workflow) | Cloud accounts only. The workflow refuses to build without the Supabase variables. |
| Any build without valid Supabase settings | A "temporarily unavailable" screen. **Never** device-only accounts. |
| `npm run dev`, or `VITE_ALLOW_LOCAL_MODE=true` | Device-only test accounts (development and automated tests only). |

Security: only the public anon/publishable key is used in the browser; any build containing a secret
(`service_role` / `sb_secret_`) key is refused. Each table has row-level security, so a user can only
read and write their own rows.

### Setting up Supabase (free tier)
1. Create a project at supabase.com (free plan).
2. Apply **`supabase/migrations/20261220000000_cloud_hardening.sql`**, either with the approval-gated
   GitHub workflow `.github/workflows/supabase-migrate.yml` (no pasting; setup steps are at the top of that
   file, in HANDOVER.md and step by step in `docs/connect-supabase.md`; it needs two approvals and never shows anyone the password) or in the SQL editor. It works on an empty project and on one that already ran the old v1 schema,
   can be run more than once, never deletes data, and stops without changing anything if a DAYFLOW-named
   table looks like it belongs to another app. `supabase/checks/verify.sql` is read-only: it reads system
   catalogs only (never your rows) inside a read-only transaction.
3. Put the project URL and the **anon/publishable** key in the GitHub repository variables
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (or in `.env` locally). Never the service_role key.
4. Authentication → URL Configuration: set the Site URL to the site address and add it (and `<site>/reset`)
   to the Redirect URLs. Authentication → Policies/Settings: minimum password length 8.
5. Optional: enable Google under Authentication → Providers, then set the variable `VITE_GOOGLE_SIGN_IN=true`.

**Free-tier limits.** If Supabase rejects requests because a quota is reached, DAYFLOW shows a plain message,
keeps every change on the device and retries later. DAYFLOW never upgrades or enables paid services.

## How sync works
- Every change is applied on the device first, saved, and added to an **outbox**.
- The outbox is uploaded as idempotent **upserts keyed by client-generated UUIDs**: retries never duplicate.
  Habit check-ins use deterministic ids per habit + day, so two devices can't double-count a day.
- **Newest edit wins**, per record, enforced by the database: an upload older than the stored row is ignored
  and the newer row is sent back to that device. Timestamps more than 5 minutes in the future are clamped,
  so a device with a wrong clock can't win every conflict. Timestamps are compared as instants, never as text.
- Deletions are stored as tombstones so they reach every device; a pending local delete is never undone by
  an older server copy.
- Pulls use a server-set `synced_at` cursor and re-read a 2-minute overlap, so rows committed slightly out
  of order are not missed. Merging the same row twice changes nothing.
- **First sign-in on a device**: the app shows "Loading your account" until the account has been downloaded
  once. Only then does it decide whether onboarding is needed, so a new phone can't create duplicate
  projects or reset settings. Without internet it waits and says so.
- Sync runs after sign-in, on reconnect, on focus, about 1 s after edits, on realtime changes from your other
  devices and every 30 s. Records larger than 256 KB stay on the device with a clear message.
- **Sign out** signs out of this device only. You can also choose *Remove data from this device* (shared
  computers); DAYFLOW tries to upload first and warns about anything not yet uploaded.

## Builds
- `DAYFLOW_REQUIRE_CLOUD=1` (set by the deploy workflow) refuses to build without a valid cloud configuration
  or with `VITE_ALLOW_LOCAL_MODE`. A secret key is refused in every build.
- `BASE_PATH` sets the sub-path, e.g. `BASE_PATH=/dayflow/` for GitHub Pages.

## Publishing it (free, GitHub Pages)

`.github/workflows/deploy.yml` runs on every push to `main`: it checks the Supabase variables, runs the unit
tests, builds and publishes to `https://<owner>.github.io/<repo>/`. `.github/workflows/ci.yml` tests every
other branch and pull request (unit tests, database migration tests, build) and never deploys.

1. The repository must be **public** (GitHub Pages is free only for public repositories).
2. Settings → Pages → Source: **GitHub Actions**.
3. Settings → Secrets and variables → Actions → **Variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
   (and optionally `VITE_GOOGLE_SIGN_IN`).

GitHub Pages can't rewrite URLs, so the workflow copies `index.html` to `404.html`: deep links and refreshes
work, but are served with HTTP status 404 (harmless for users).

## Natural-language quick add
`Q` anywhere (or ⌘K/Ctrl+K → Add task). Examples:
- `Study mathematics every Monday at 6 PM #School p2 @focus`
- `Pay rent every month on the 1st` · `Standup every weekday 9:15am` · `Bins every other tuesday`
- `Call mom tomorrow 3pm for 30m` · `Report every! week` (repeats from completion date) · `Pill daily until jan 5`

Ambiguous input (e.g. `at 6` without AM/PM, `3/4`, an unknown `#project`) opens a **review step** before saving.

## Working with many tasks
- **Multi-select**: *Select* in any task view, Ctrl/⌘-click, Shift-click for a range, or long-press on touch.
  The bar at the bottom completes, reschedules, sets priority, adds/removes labels, moves or deletes the selection
  in one step, with one **Undo** (also Ctrl/⌘+Z). Esc clears the selection.
- **Activity** (sidebar → Activity, or a project's menu): a private, synced history of task, project, section and
  label changes, with time and device. Deleted items can be **restored** from it for 30 days.
- **Duplicate project** (project menu): choose sections, subtasks, completed tasks, labels, dates and comments.
  Every copied record gets a new id, so the copy never touches the original.
- **Undo safety**: an Undo button undoes exactly its own action, and refuses (changing nothing) if those records
  were changed again afterwards, including from another device.

## Honest limitations
- **Reminders** use the browser Notification API and fire while DAYFLOW is open (tab or installed app).
  Free web apps can't wake up when fully closed without a push server; reminders missed while closed
  are delivered to the in-app inbox on next open (within 24 h). iPhone/iPad need iOS 16.4+ and Home-Screen install.
- **Attachments**: files are not uploaded (to stay within free storage); tasks support links to files in your own drive.
- **Assistant** is rule-based and runs on-device. It does not use an AI model and never claims to; every change it
  proposes requires pressing *Apply*.
- **Finance** totals are per currency, from your own entries. No exchange-rate conversion; no bank connections.
  The "recorded balance" is not a verified bank balance.
- **Drag and drop** uses native HTML5 DnD (mouse/trackpad). On touch screens use the task menu's
  *Move to…*, *Move up/down* and date shortcuts, which do the same operations.
- **Activity** shows changes made in DAYFLOW from this version on; it starts empty. Each account has a single
  user, so "who" is the account name plus the device. A deletion of more than ~200 KB of records keeps its
  entry but cannot be restored from Activity (Undo right after still works on that device).
- **Language**: English only for now.
- Cloud accounts and sync are tested against a simulated Supabase (unit tests) and a local PostgreSQL copy of
  the database rules (`npm run test:db`). They have **not yet been run against the real Supabase project**.
