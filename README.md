# DAYFLOW

**Your entire life, organized in one place.**

DAYFLOW is a free, local-first productivity platform: tasks & projects, calendar, habits, notes, goals,
personal finance, analytics and a rule-based assistant. **Every feature is free.** There is no paid plan,
no paywall and no payment field anywhere in the app.

Stack: React 18 · TypeScript · Tailwind CSS · Vite · Recharts · lucide-react · optional Supabase (free tier).

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm run build && npm run preview   # production build + service worker (offline / installable PWA)
npm test             # unit tests (natural-language parser, recurrence, filters, time zones)
npm run e2e          # end-to-end browser workflows (needs `npm run preview` running, Playwright installed)
```

## Two modes

| | Local mode (default) | Cloud mode (optional) |
|---|---|---|
| Setup | none | a **free** Supabase project |
| Data | this browser (localStorage), works offline | Postgres with row-level security + local offline copy |
| Sign-up / sign-in | ✅ (password hashed with PBKDF2, on-device) | ✅ Supabase Auth |
| Email verification, reset-by-email | ❌ (no email server) — explained in the UI | ✅ |
| Google sign-in | ❌ hidden | ✅ if you enable the Google provider in Supabase |
| Cross-device sync | ❌ (same-device tabs stay in sync) | ✅ realtime + offline queue |

### Enabling cloud mode (free tier)
1. Create a project at supabase.com (the free tier does not require a credit card at time of writing; check their current terms).
2. In the SQL editor run `supabase/schema.sql`. It creates one table per collection
   (tasks, projects, project_sections, labels, saved_filters, events, habits, habit_completions, notes, …,
   budget_categories, finance_transactions, budgets, savings_goals, goals, notifications, preferences),
   enables **row-level security** (`user_id = auth.uid()`) on every table, and adds `delete_my_account()`.
3. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
   Only the public anon key goes in the frontend — **never** the service-role key.
4. Optional: enable Google under Authentication → Providers (free; requires a Google Cloud OAuth client).

## Publishing it (free, GitHub Pages)

`.github/workflows/deploy.yml` runs the unit tests, builds the app and publishes it to GitHub Pages on every
push to `main`. The site lives at `https://<owner>.github.io/<repo>/`. To set it up:

1. The repository must be **public**: GitHub Pages is free only for public repositories.
2. Settings → Pages → Source: **GitHub Actions**.
3. Optional, for cloud mode: Settings → Secrets and variables → Actions → **Variables**, then add
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Run the workflow again. In Supabase, open
   Authentication → URL Configuration and set the Site URL to the Pages address.

The `BASE_PATH` build variable controls the sub-path, for example `BASE_PATH=/dayflow/ npm run build`.
GitHub Pages can't rewrite URLs, so the workflow copies `index.html` to `404.html`. This makes deep links and
page refreshes work, but GitHub returns them with HTTP status 404. That's harmless for people using the app.

**Free-tier limits.** If Supabase rejects requests because a quota is reached, DAYFLOW shows a plain message,
keeps every change on the device and retries later. DAYFLOW never upgrades or enables paid services.

## How sync works (cloud mode)
- Every change is applied locally first, persisted, and appended to an **outbox**.
- The outbox is pushed as idempotent **upserts keyed by client-generated UUIDs**, so retries can't create duplicates.
  Habit check-ins use deterministic ids per habit+day, so two devices can't double-count a day.
- Deletions are sent as tombstones so they reach other devices.
- Pulls use a server-set `synced_at` cursor (immune to device clock skew); conflicts resolve last-write-wins per record.
- Sync runs on load, on reconnect, on focus, ~1 s after edits, on realtime notifications and every 30 s.

## Natural-language quick add
`Q` anywhere (or ⌘K/Ctrl+K → Add task). Examples:
- `Study mathematics every Monday at 6 PM #School p2 @focus`
- `Pay rent every month on the 1st` · `Standup every weekday 9:15am` · `Bins every other tuesday`
- `Call mom tomorrow 3pm for 30m` · `Report every! week` (repeats from completion date) · `Pill daily until jan 5`

Ambiguous input (e.g. `at 6` without AM/PM, `3/4`, an unknown `#project`) opens a **review step** before saving.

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
- **Language**: English only for now.
- Cloud sync code is implemented against the Supabase API but was verified only in local mode in this build
  environment (no Supabase project was available here).
