# Connecting DAYFLOW to your Supabase project, step by step

This guide sets up the database for DAYFLOW's cloud accounts in your own Supabase project. It uses the
approval-gated GitHub workflow (`.github/workflows/supabase-migrate.yml`), so you never paste SQL into
Supabase. Nobody, including Claude, ever sees your database password.

Everything here is free: Supabase's Free plan, plus GitHub Actions, environments and rulesets on a
public repository. Nothing needs a payment card (see "Is this free for this repository?" below).

**Before you start**
- Allow about 45 minutes.
- Use a computer with a web browser. Phone screens hide some GitHub settings.
- Have a password manager open (any free one is fine).
- **Never paste the database password or connection string into a chat, an issue, a commit, a file in
  the repository, or a screenshot.** It belongs in one place only: the GitHub secret box in Step 4.

> **About button names.** Button and menu names are as of December 2026. Supabase and GitHub
> sometimes rename things. If a label differs, look for the closest match. Don't skip the step.

---

## What you will end up with

```
GitHub (this repository)
 └─ Environment "supabase-production"   ← you must approve every job that uses it
     ├─ secret  SUPABASE_DB_URL          ← database connection string (contains the password)
     └─ variable SUPABASE_SSL_ROOT_CERT  ← Supabase's public certificate (not a secret)

Workflow run (started by a tag named db-migrate-…)
 1. plan    no secret, no database: checks the files, rehearses, shows you the plan
 2. check   APPROVAL 1 → read-only look at your database
 3. apply   APPROVAL 2 → applies the migration (all or nothing), then checks again
```

The reviewed files have these fingerprints (SHA-256). You will compare them with what the workflow
shows you in Step 9.

| File | SHA-256 |
|---|---|
| `supabase/migrations/20261220000000_cloud_hardening.sql` | `eff82729f0a1b22e0825136474d08cf6a3f7a0408c15374c14dd193e918259a9` |
| `supabase/checks/verify.sql` | `e17a58079bdbe5d8733871153a42acdbe419e14ab1b4cc8f19878c1846bba034` |
| `.github/workflows/supabase-migrate.yml` | `ee35182a5e316cd2323be5ab94d07dfcd8fe85213723246bab8eb9b158c066c9` |
| `.github/scripts/db-guard.sh` | `a81e1e9413010b1c356f224a8d3fde87a8e4c4d5fb17349b06e45793d4e06e0d` |

The guard script changed on 21 December 2026: it now verifies Supabase's pooler against the
Supabase Root 2021 CA stored in `supabase/certs/supabase-root-2021-ca.crt` (SHA-256
`80:70:25:AD:…:72:E6:CA:FA`, checked by the script itself), because the first real run showed the
system CA list cannot verify the pooler. The migration and verify.sql are unchanged. (Earlier commits such as `afec4eb` have an older guard script with a different fingerprint.
Don't start a run from them.)

### Is this free for this repository?

Yes. The repository is **public**, and for public repositories GitHub's documentation lists every
feature used here as available on all current plans, including GitHub Free:

| Feature | GitHub's documentation says |
|---|---|
| Environments, environment secrets and variables, deployment branch and tag rules | "available in public repositories for all current GitHub plans" |
| Required reviewers, **Prevent self-review**, **Allow administrators to bypass** | Free, Pro and Team plans have them "only for public repositories", so they're available here |
| Secrets released only after approval | "a job cannot access environment secrets until one of the required reviewers approves it" |
| One approval per job | Reviewers "approve workflow jobs that reference the environment", so this workflow's two jobs ask twice |
| Rulesets, including tag rulesets with Restrict creations/updates/deletions and a bypass list | "available in public repositories with GitHub Free" |

Source: GitHub's official documentation source (`github/docs`, commit `92b5c4d`, 18 December 2026),
pages *Deployments and environments*, *Managing environments* and *About rulesets*.

**Keep the repository public.** If it were made private on GitHub Free, GitHub would ignore the
environment's protection rules and secrets. The workflow would then fail when it tries to use the
secret, so nothing would run unprotected.

Not checked: your account's plan itself (Claude can't see it), and whether GitHub prompts twice in
practice. The workflow has never run, so the approval prompts haven't been observed.

---

## Part A: GitHub settings (Steps 1–3)

### Step 1: Restrict who can start a migration (tag ruleset)

**Why.** A migration run starts when someone pushes a tag whose name begins with `db-migrate-`. This
rule makes sure only repository admins (you) can create, move or delete such tags.

1. Open the repository on github.com, then click **Settings** (top bar, far right).
2. In the left menu, click **Rules → Rulesets**.
3. Click **New ruleset → New tag ruleset**.
4. **Ruleset name:** `db-migrate tags`.
5. **Enforcement status:** **Active**.
6. **Bypass list:** click **Add bypass**, tick **Repository admin**, and click **Add selected**.
7. **Target tags:** click **Add target → Include by pattern**, type `db-migrate-*`, and click **Add
   inclusion pattern**.
8. Under **Rules**, tick **Restrict creations**, **Restrict updates** and **Restrict deletions**.
   Leave the other rules unticked.
9. Click **Create**.

**Risk it leaves.** It doesn't stop admins, and that includes tools acting with your access (such as a
Claude session with push access to this repository). The approval gates in Step 2 are what protect
you there.

### Step 2: Create the protected environment and its two approval gates

**Why.** An *environment* is a locked box for the database secret. GitHub hands the secret to a job
only after a required reviewer (you) clicks **Approve**. The workflow has two jobs that use this
environment (check, then apply), so you approve twice: once before anything touches the database, and
once before anything changes.

1. **Settings → Environments → New environment**. Name it exactly `supabase-production` and click
   **Configure environment**.
2. Tick **Required reviewers** and add your own GitHub account. You'll be the only reviewer.
3. **Prevent self-review:** leave **unticked**. If ticked, the person who started the run (you, when
   you push the tag) can't approve it, and you'd be locked out.
4. **Wait timer:** leave it off.
5. **Allow administrators to bypass configured protection rules:** make sure it is **unticked**.
   Otherwise an admin could skip the approval step entirely.
6. Click **Save protection rules**.
7. **Deployment branches and tags:** choose **Selected branches and tags**, then click **Add deployment
   branch or tag rule**.
   - Ref type: **Tag**.
   - Name pattern: `db-migrate-*`.
   - Click **Add rule**.
   - Add nothing else. This means the secret can never be used by a run started from a branch push or
     the **Run workflow** button.
8. Leave the **Environment secrets** and **Environment variables** sections empty for now. You'll fill
   them in Steps 4 and 5.

**Risks.**
- If you ever add a second reviewer, they can release the secret too. Keep it to yourself.
- The approval screen does not show you the code. It shows the commit. That is why Step 9 asks you to
  compare commit and fingerprints before approving.

### Step 3: Tighten Actions settings

**Why.** It limits what any workflow can do, as a general safety net.

1. **Settings → Actions → General.**
2. **Workflow permissions:** choose **Read repository contents and packages permissions**.
3. Untick **Allow GitHub Actions to create and approve pull requests**.
4. **Approval for running fork pull request workflows from contributors:** choose **Require approval for
   all external contributors**.
5. Click **Save** in each section you changed.

Pull requests from forks never receive secrets anyway, and this workflow doesn't run for pull requests
at all.

---

## Part B: Supabase connection information (Steps 4–5)

### Step 4: Set a fresh database password and get the Session pooler connection string

**Why a fresh password.** The connection string contains your database password, the most powerful
credential in your project. You'll change it again at the end (Step 12), so the copy stored in GitHub
becomes useless afterwards.

**Why the Session pooler.** GitHub's runners usually can't reach Supabase's direct connection address,
which needs IPv6 (this is likely but not confirmed). The Session pooler works over IPv4 and behaves
like a normal connection.

1. Sign in at supabase.com and open your DAYFLOW project.
2. Go to **Project Settings** (gear icon) → **Database** → **Reset database password**.
   - Let your password manager (or Supabase's **Generate a password** button) create a **strong random
     password**: at least 24 characters, with symbols allowed.
   - Save it in your password manager. Click **Reset password**.
3. Click the **Connect** button at the top of the project page.
4. Choose the **Session pooler** connection string. Make sure it is **not** "Direct connection" and
   **not** "Transaction pooler". It looks like:
   `postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`
   - The host should end in `.pooler.supabase.com` and the port should be `5432`.
5. **Encode the password for the connection string.** Inside a connection string, characters such as
   `@ : / ? # % & + =` and spaces have special meanings. Your password has to be "percent-encoded" so
   they are read as part of the password. For example, `@` becomes `%40` and `#` becomes `%23`.
   Letters, digits and `- . _ ~ ! * ' ( )` stay as they are.

   Do it on your own computer, never with an online encoder (that would send your password to a
   website). Pick **one** method:
   - **Browser, no install:**
     1. Open a new empty tab (type `about:blank` in the address bar).
     2. Press **F12** (Mac: **⌥⌘J** in Chrome, **⌥⌘K** in Firefox) and click **Console**.
     3. Type `copy(encodeURIComponent(prompt('Password')))` and press Enter. Some browsers ask you to
        type `allow pasting` first; type it and try again.
     4. Paste your password into the box that appears and click **OK**. The encoded password is now
        on your clipboard. If your browser says `copy` is not defined, type
        `encodeURIComponent(prompt('Password'))` instead and copy the text it prints, without the quote
        marks around it.
     5. Close the tab.
   - **Terminal, if you have Python 3:**
     `python3 -c "import getpass,urllib.parse;print(urllib.parse.quote(getpass.getpass('Password: '),safe=''))"`.
     It doesn't show the password while you type. Copy the line it prints, then clear the terminal.

   Both methods produce a string the workflow accepts. They were tested: a password containing
   `!@#$%^&*()-_=+[]{};:,.<>/?|~`, a space, quotes and a backslash connected correctly once encoded. If
   your password has only letters and digits, the encoded form is identical and you can skip this.
6. Back on GitHub: **Settings → Environments → supabase-production → Environment secrets → Add
   environment secret**.
   - **Name:** `SUPABASE_DB_URL`.
   - **Value:** paste the connection string, then replace `[YOUR-PASSWORD]` (including the square
     brackets) with your **encoded** password from item 5 above. Do this inside the GitHub box, so the
     finished string never sits in a text file.
   - If you forget to encode, the check job stops at "Connection settings". It shows a message
     pointing back to this step, and doesn't print the value or connect. Fix the secret and start a
     new run.
   - Don't add anything after `/postgres`. A `?sslmode=…` or any other `?` part is refused on purpose.
   - Click **Add secret**.
7. **Do not** add it under Settings → Secrets and variables → Actions → **Repository secrets**. A
   repository secret isn't protected by your approval. It must be an **environment** secret.

**Risks.**
- **Broad access:** this string gives full database access: it can read every row and change any
  table.
- **What protects it:**
  - GitHub encrypts it, and no one can read it back, not even you.
  - It is released only to the two approved jobs.
  - The workflow never prints it (tested), and GitHub masks it in logs.
- **What remains:** anyone who can change the workflow code and get you to approve a run could misuse
  it. Hence the commit check in Step 9.

### Step 5: Add Supabase's certificate, so the connection is verified (TLS)

> **Update (21 Dec 2026): you can skip this step.** The certificate is now in the repository and the
> workflow uses it automatically. Only add the variable if Supabase ever changes its certificate.
> A real run showed Option B below (system certificate list) fails for the pooler.

**Why.** The workflow always connects with `verify-full`. It checks that the server's certificate is
genuine and belongs to the host name it dialled, *before* your password is sent. This stops someone
impersonating Supabase. To check the certificate, it needs to know which authority signs it.

There are two options; you can start with A.

**Option A (recommended): Supabase's own CA certificate**
1. In Supabase: **Project Settings → Database → SSL Configuration → Download certificate**. You get a
   small text file, usually named something like `prod-ca-2021.crt`.
2. Open it in a plain text editor (Notepad or TextEdit). It should start with
   `-----BEGIN CERTIFICATE-----` and end with `-----END CERTIFICATE-----`.
3. *Optional, for the cautious:* if you have a terminal, run
   `openssl x509 -in prod-ca-2021.crt -noout -subject -issuer -enddate`.
   - The subject or issuer should mention Supabase.
   - The end date should be in the future.
4. On GitHub: **Settings → Environments → supabase-production → Environment variables → Add environment
   variable**.
   - **Name:** `SUPABASE_SSL_ROOT_CERT`.
   - **Value:** the whole file content, including the BEGIN and END lines.
   - Click **Add variable**.

This certificate is **public**, not a secret, which is why it goes in a *variable*. Download it only
from your own signed-in Supabase dashboard, never from a link someone sends you.

**Option B: the system certificate list.** Don't add the variable. The workflow then trusts the
standard public certificate authorities installed on GitHub's runner. It is still `verify-full`.

**Unverified:** I haven't confirmed which certificate Supabase's Session pooler presents to clients, so
I can't say for sure whether A, B or both will work. **Either way, a wrong guess is safe.** If
verification fails, the check job stops at the connection step with an error containing words like
"certificate verify failed". The password is never sent and nothing in the database is touched. In
that case:
- remove the variable (switch to B), or add it (switch to A);
- start a new run (Step 8 with a new tag name).

---

## Part C: Running it (Steps 6–10)

### Step 6: Make sure the order is right

- **Do this before** you add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` and deploy the
  cloud-enabled app. The app expects the tables and the `dayflow_delete_account` function to exist.
- **If your project is not used only by DAYFLOW** (other apps' tables in the `public` schema): the
  migration replaces policies and permissions on any table named like DAYFLOW's (`tasks`, `notes`,
  `goals`, …). It stops by itself if those tables don't look like DAYFLOW's, but a dedicated project is
  the safe choice.

### Step 7: Turn the automation on

**Settings → Secrets and variables → Actions → Variables tab → New repository variable.**
- **Name:** `DAYFLOW_DB_AUTOMATION`.
- **Value:** `on`.

**Why.** Until this exists, the workflow skips everything, even if a tag is pushed. It is your master
switch.

### Step 8: Start a run by creating a tag (in the browser)

1. On the repository page, click **Releases** (right side) → **Draft a new release**.
2. Click **Choose a tag**, type a new name such as `db-migrate-2026-12-20`, and click **Create new tag
   on publish**.
3. **Target:** choose the branch `claude/cloud-auth-sync`.
   - If you want to be exact, choose **Recent commits** and pick `84cf064` or a later commit whose four
     fingerprints still match the table.
     Don't pick an older commit: its guard script fingerprint won't match the table.
   - The plan job tells you exactly which commit it used. You'll check it in Step 9.
4. **Title:** `Database migration (not an app release)`. Tick **Set as a pre-release**.
5. Click **Publish release**. This creates the tag, and the run starts. Pushing a tag does not deploy
   the app: the deploy workflow runs only for `main`.

**Why a tag.** GitHub's **Run workflow** button only works for workflows already on `main`, and nothing
has been merged into `main`. A tag lets you run exactly the reviewed commit without merging or
deploying anything.

### Step 9: Read the plan, then APPROVAL 1 (read-only check)

1. Go to **Actions → Supabase migration** and click the new run.
2. Wait for the **plan** job to turn green. It needs no approval, has no secret and never touches
   Supabase. It:
   - confirms the commit is on `claude/cloud-auth-sync` or `main`;
   - confirms the SQL files match the pinned fingerprints;
   - rehearses the whole migration on a throwaway test database.
3. Scroll down to the run **Summary** and read the "Database migration plan" table. Check every row:
   - **Commit** is the commit you chose in Step 8.
   - **Migration SHA-256** and **verify.sql SHA-256** match the table at the top of this guide.
   - **Workflow SHA-256** and **Guard script SHA-256** match the table at the top of this guide. These
     two are your protection against changed workflow code.
   - You can expand **Full migration** to read the SQL that will run.
4. If anything differs, **don't approve**. Click **Cancel workflow** instead. Nothing has touched your
   database.
5. If everything matches: click **Review deployments**, tick `supabase-production`, and click **Approve
   and deploy**. This is **APPROVAL 1**. It releases the secret to the **check** job only.

The check job re-verifies commit and fingerprints, validates the connection string (without printing
it) and connects with `verify-full`. It then runs `verify.sql`, which only reads system information:
table definitions, policies, permissions. It never reads your users' records. It refuses to run
unless the database confirms the session is read-only.

### Step 10: Read the check output, then APPROVAL 2 (apply)

Open the **check** job → step **Read-only status check**. You'll see two tables.

**Table 1, one line per DAYFLOW table.**
- **Brand-new project:** every line shows `exists = f`. That's fine; the migration will create them.
- **Some tables already exist:** look for warning signs. **Do not approve** if any existing table shows
  `has_dayflow_columns = f`. That table probably belongs to something else.

**Table 2, project facts.**
- `dayflow_names_used_by_non_tables` should be empty.
- `profiles_kind` can be anything. A `profiles` table or view that isn't DAYFLOW v1's exact view is left
  alone.
- `dayflow_functions` should be empty (new project) or list only functions marked `[DAYFLOW]`. Any
  `[NOT DAYFLOW]` means the migration will refuse.
- `checked_as` should be `postgres`, or `postgres.<ref>` depending on how the pooler reports it.

The migration checks all of this again by itself and stops, changing nothing, on any problem. Still,
reading it first means no surprises.

**If you're happy:** go back to the run → **Review deployments** → tick `supabase-production` →
**Approve and deploy**. This is **APPROVAL 2**.

**What the apply job does:**
- re-checks commit and fingerprints;
- runs the migration as **one transaction**;
- runs the read-only check again.

**If anything fails halfway:** the database rolls back to exactly how it was. This covers an error, a
dropped connection, a cancelled job, waiting more than 10 s for a lock held by app traffic, or any
statement taking over 5 min. You can read the error, fix the cause and start a new run with a new tag
name. The migration is safe to run more than once.

**Don't want to continue?** Click **Reject** (or **Cancel workflow**). Nothing changes.

---

## Part D: Afterwards (Steps 11–12)

### Step 11: Verify the database

1. **Read the apply job's last step, "Status after the migration".** Every one of the 20 tables should
   show:
   - `exists = t`, `rls_enabled = t`, `has_dayflow_columns = t`, `hardening_applied = t`;
   - `open_policies = 0`;
   - `anon_can_select = f` and `authenticated_can_delete = f`;
   - policies `own rows insert/select/update [authenticated]` (for `preferences`: `own preferences …`);
   - one trigger named `<table>_guard`.

   In the project row, `dayflow_functions` should list `dayflow_delete_account()`,
   `dayflow_guard_preferences()` and `dayflow_guard_row()`, all `[DAYFLOW]`.
2. **Optional, in the Supabase dashboard (read-only clicking):**
   - **Table Editor:** the 20 tables appear, each with an RLS indicator.
   - **Authentication → Policies:** each table has the three "own rows" policies.
   - **Database → Functions:** the three `dayflow_*` functions.
3. **Optional manual check:** open **SQL Editor**, paste the contents of `supabase/checks/verify.sql`
   and click **Run**. It can't change anything (it runs read-only and undoes itself), so this is safe.
   You'd still be pasting SQL, so skip it if you'd rather not.
4. **Real app test, after you configure and deploy the app (separate step, see HANDOVER.md §9):**
   - Create **two test accounts** with made-up content (no real financial details).
   - Check that each sees only its own data and that sync works on two devices.
   - Check that deleting a test account works.

### Step 12: Remove the credential and switch automation off

Do all of these, even if the run failed.

1. **Delete the secret:** **Settings → Environments → supabase-production →** `SUPABASE_DB_URL` →
   **Remove**. Why: no future run can use it.
2. **Reset the database password again** in Supabase (**Project Settings → Database → Reset database
   password**) and store the new one in your password manager. Why: even if the old string had leaked
   somewhere, it no longer works.
   - This **does not affect the DAYFLOW app**, which uses the public anon key, not the database
     password.
3. **Switch the master switch off:** **Settings → Secrets and variables → Actions → Variables →**
   `DAYFLOW_DB_AUTOMATION` → set it to `off`, or delete it.
4. **Optional:**
   - Delete the pre-release from **Releases**. The tag can stay; it's harmless without the secret.
   - Delete the run's logs (**Actions → the run → ⋯ → Delete all logs**). The repository is public, so
     anyone can read Actions logs. They contain no records or passwords, but they do show table and
     policy names and your project's pooler host name.
   - Keep the environment and ruleset for next time. Without the secret and the switch, they do
     nothing.

If someone later clicks **Re-run jobs** on the old run, it fails safely: the switch is off, the secret
is gone, and approval would be needed anyway.

---

## What has been tested and what hasn't

**Tested** (automated, on a throwaway local PostgreSQL 16 with a Supabase stand-in, and in GitHub CI):

| Area | Evidence |
|---|---|
| Empty project, v1 project, partial tables, insecure hand-made tables; run twice | Database scenarios 1–6; existing rows byte-for-byte unchanged |
| Stops and changes nothing on incompatible objects | Scenarios 4, 7, 9, 13, including wrong types, missing key, extra required column, foreign trigger, clashing type, inheritance, another owner, not a Supabase database |
| Other apps' functions and `profiles` objects untouched | Scenarios 8, 11, 12 |
| All-or-nothing with a 10 s lock limit | Scenario 14: gave up after 10 s, nothing changed |
| `verify.sql` is read-only | Scenarios 10, 15: no transaction ID used; refuses outside a read-only transaction |
| Account isolation (RLS), anon blocked, account deletion | Behaviour checks in scenarios 1–3 and 5 |
| Workflow rules: secret only in gated jobs, pinned action, no token on disk, verify-full, pinned fingerprints, re-checks before connecting, no script injection | `tests/workflow.test.ts` (30 tests), actionlint, shellcheck |
| Guard script refuses unsafe connection strings and never prints them | `tests/workflow.test.ts`, with made-up strings only |
| Percent-encoded passwords with special characters work; unencoded ones are refused | Encoded login proven against a throwaway local PostgreSQL 16 (psql `\conninfo` only, no SQL); guard tests for both encoders and each unencoded character |

**Not yet verified** (needs your real project or a real run):

| Item | If it goes wrong |
|---|---|
| The workflow has **never run on GitHub**. Approval prompts, the branch check (`fetch-depth: 0` fetching branches on a tag run) and the run summary haven't been observed for real. | Any failure in plan or check happens before changes. If the branch check fails, plan stops. |
| Which certificate the Session pooler presents (Option A, B or both) | Connection refused before the password is sent; switch option |
| GitHub runners reaching the Session pooler over IPv4 | Connection fails; nothing changed |
| The migration on Supabase's real Postgres (version 15 or 17) and real `auth` schema | Any error rolls back; the run reports it |
| Exact `profiles` match on Supabase's Postgres version | Worst case the old unused view stays; nothing else affected |
| `postgres` being allowed to delete from `auth.users` (needed by `dayflow_delete_account`) | Account deletion in the app shows an error; data intact |
| Realtime updates with RLS, emails, password reset links, Google sign-in, real devices | Found during the app test in Step 11 |
| Button and menu names in GitHub and Supabase | Look for the closest match |

**Assumptions**
- The Supabase project is dedicated to DAYFLOW.
- You are the only person with admin or write access to the repository.
- You approve only after the commit and fingerprints match (Step 9).
