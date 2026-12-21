// Security rules for the approval-gated database workflow (.github/workflows/supabase-migrate.yml)
// and its guard script. Nothing here connects to a database: the guard script is run only with
// made-up connection strings, to check what it accepts and that it never prints them.
import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'

const WF_PATH = '.github/workflows/supabase-migrate.yml'
const raw = readFileSync(WF_PATH, 'utf8')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const wf: any = parse(raw)
const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const jobs: Record<string, any> = wf.jobs
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const steps = (j: string): any[] => jobs[j].steps
const usesSecret = (x: unknown) => JSON.stringify(x).includes('secrets.')

describe('database workflow: triggers and permissions', () => {
  it('runs only on db-migrate-* tags or a manual start, never for pull requests', () => {
    expect(Object.keys(wf.on).sort()).toEqual(['push', 'workflow_dispatch'])
    expect(wf.on.push).toEqual({ tags: ['db-migrate-*'] })
  })
  it('the GitHub token can only read the repository', () => {
    expect(wf.permissions).toEqual({ contents: 'read' })
    for (const j of Object.values(jobs)) expect(j.permissions).toBeUndefined()
  })
  it('does nothing until the owner opts in', () => {
    expect(jobs.plan.if).toBe("vars.DAYFLOW_DB_AUTOMATION == 'on'")
    expect(jobs.check.needs).toBe('plan')
    expect(jobs.apply.needs).toEqual(['plan', 'check'])
  })
  it('never runs two migrations at once', () => {
    expect(wf.concurrency).toEqual({ group: 'supabase-migration', 'cancel-in-progress': false })
  })
})

describe('database workflow: the credential', () => {
  it('only the two approval-gated jobs can see the secret, and only SUPABASE_DB_URL is used', () => {
    expect(usesSecret(jobs.plan)).toBe(false)
    expect(jobs.plan.environment).toBeUndefined()
    expect(jobs.check.environment).toBe('supabase-production')
    expect(jobs.apply.environment).toBe('supabase-production')
    expect([...raw.matchAll(/secrets\.(\w+)/g)].map(m => m[1]).every(n => n === 'SUPABASE_DB_URL')).toBe(true)
  })
  it('the secret is never at workflow or job level, only on the steps that connect', () => {
    expect(usesSecret(wf.env)).toBe(false)
    for (const j of ['check', 'apply']) {
      expect(usesSecret(jobs[j].env ?? {})).toBe(false)
      for (const s of steps(j)) if (usesSecret(s)) expect(s.uses).toBeUndefined()
    }
  })
  it('no ${{ }} expression is pasted into a shell script (no script injection)', () => {
    for (const j of Object.keys(jobs)) for (const s of steps(j)) if (s.run) expect(s.run).not.toContain('${{')
  })
  it('every action is pinned to a full commit and never keeps the GitHub token on disk', () => {
    for (const j of Object.keys(jobs)) for (const s of steps(j)) if (s.uses) {
      expect(s.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/)
      expect(s.with['persist-credentials']).toBe(false)
      expect(s.with.ref).toBe('${{ github.sha }}')
    }
  })
  it('TLS is verify-full (certificate and host name), never just "require"', () => {
    expect(raw).not.toMatch(/sslmode[=:]\s*require|PGSSLMODE:\s*require/)
    const guard = readFileSync('.github/scripts/db-guard.sh', 'utf8')
    expect(guard).toContain('PGSSLMODE=verify-full')
    for (const j of ['check', 'apply']) {
      const order = steps(j).map(s => s.run ?? '')
      const guardIdx = order.findIndex(r => r.includes('db-guard.sh connection'))
      const firstPsql = order.findIndex(r => r.includes('psql'))
      expect(guardIdx).toBeGreaterThanOrEqual(0)
      expect(guardIdx).toBeLessThan(firstPsql)
      for (const r of order.filter(r => r.includes('psql'))) expect(r).toContain('. "$RUNNER_TEMP/pgenv"')
    }
  })
})

describe('database workflow: exactly the reviewed migration', () => {
  it('the pinned fingerprints are those of the files in this commit', () => {
    expect(wf.env.EXPECTED_MIGRATION_SHA256).toBe(sha(wf.env.MIGRATION))
    expect(wf.env.EXPECTED_CHECK_SHA256).toBe(sha(wf.env.CHECK))
  })
  it('the plan job checks branch and fingerprints and rehearses locally before any approval', () => {
    const runs = steps('plan').map(s => s.run ?? '').join('\n')
    expect(runs).toContain('git merge-base --is-ancestor')
    expect(wf.env.ALLOWED_BRANCHES).toBe('claude/cloud-auth-sync main')
    expect(runs).toContain('EXPECTED_MIGRATION_SHA256')
    expect(runs).toContain('bash tests/db/run.sh')
    expect(runs).toContain('GITHUB_STEP_SUMMARY')
  })
  it('both gated jobs re-check commit and fingerprints before connecting', () => {
    for (const j of ['check', 'apply']) {
      const first = steps(j).find(s => s.run)
      expect(first.run).toBe('bash .github/scripts/db-guard.sh files')
      expect(first.env).toMatchObject({ SHA: '${{ github.sha }}', PLAN_COMMIT: '${{ needs.plan.outputs.commit }}' })
    }
  })
  it('the check job runs only verify.sql, read-only; only the apply job runs the migration', () => {
    const check = steps('check').map(s => s.run ?? '').join('\n')
    expect(check).not.toContain('$MIGRATION')
    expect(check).toContain("-c 'set default_transaction_read_only = on' -f \"$CHECK\"")
    expect(steps('apply').filter(s => (s.run ?? '').includes('-f "$MIGRATION"'))).toHaveLength(1)
  })
})

describe('verify.sql and the migration (static checks)', () => {
  const verify = readFileSync('supabase/checks/verify.sql', 'utf8').replace(/--.*$/gm, '')
  const mig = readFileSync('supabase/migrations/20261220000000_cloud_hardening.sql', 'utf8')
  it('verify.sql starts a read-only transaction, refuses otherwise, and ends with rollback', () => {
    expect(verify.trim().startsWith('begin transaction read only;')).toBe(true)
    expect(verify).toContain("current_setting('transaction_read_only') <> 'on'")
    expect(verify.trim().endsWith('rollback;')).toBe(true)
  })
  it('verify.sql contains no statement that could write', () => {
    const code = verify.replace(/'[^']*'/g, "''") // privilege names such as 'delete' are data, not statements
    expect(code).not.toMatch(/\b(insert|update|delete|create|drop|alter|grant|revoke|truncate|comment|copy|vacuum|call|commit|security definer)\b/i)
  })
  it('the migration creates only dayflow_* functions, each marked as DAYFLOW\'s', () => {
    const created = [...mig.matchAll(/create or replace function public\.(\w+)/g)].map(m => m[1]).sort()
    expect(created).toEqual(['dayflow_delete_account', 'dayflow_guard_preferences', 'dayflow_guard_row'])
    for (const f of created) expect(mig).toContain(`comment on function public.${f}() is 'DAYFLOW-managed`)
    expect(mig).not.toMatch(/drop function/i)
  })
  it('the migration sets its own lock and statement limits inside its transaction', () => {
    expect(mig).toMatch(/begin;\n[^]*?set local lock_timeout = '10s';\nset local statement_timeout = '5min';/)
  })
  it('the only object it can drop besides policies and its own triggers is the exact v1 profiles view', () => {
    const drops = [...mig.matchAll(/\bdrop (\w+)/gi)].map(m => m[1].toLowerCase())
    expect(new Set(drops)).toEqual(new Set(['policy', 'trigger', 'view']))
    expect(mig).not.toMatch(/ilike/)
    expect(mig).toContain("execute 'drop view public.profiles'")
  })
})

describe('guard script (made-up connection strings, no network)', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dbguard-'))
  const guard = (url: string, extra: Record<string, string> = {}) =>
    spawnSync('bash', ['.github/scripts/db-guard.sh', 'connection'], {
      encoding: 'utf8', env: { PATH: process.env.PATH ?? '', RUNNER_TEMP: tmp, SUPABASE_DB_URL: url, ...extra },
    })
  const PW = 'not-a-real-password-123'
  const good = `postgresql://postgres.exampleref:${PW}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`
  const hasPsql = spawnSync('psql', ['--version']).status === 0

  it.runIf(hasPsql)('accepts a plain Supabase pooler string and forces verify-full', () => {
    const r = guard(good)
    expect(r.status).toBe(0)
    const env = readFileSync(join(tmp, 'pgenv'), 'utf8')
    expect(env).toContain('PGSSLMODE=verify-full')
    expect(env).toMatch(/PGSSLROOTCERT=\/.+\/supabase\/certs\/supabase-root-2021-ca\.crt\n/)
  })
  it.each([
    ['?sslmode=disable', `${good}?sslmode=disable`],
    ['?sslmode=require', `${good}?sslmode=require`],
    ['a non-Supabase host', `postgresql://postgres:${PW}@evil.example.com:5432/postgres`],
    ['a look-alike host', `postgresql://postgres:${PW}@supabase.com.evil.example:5432/postgres`],
    ['two hosts', `postgresql://postgres:${PW}@a.supabase.com,b.example.com/postgres`],
    ['another scheme', `mysql://postgres:${PW}@db.exampleref.supabase.co/postgres`],
    ['no password', 'postgresql://postgres@db.exampleref.supabase.co:5432/postgres'],
    ['an empty value', ''],
  ])('refuses %s, without printing the value', (_label, url) => {
    const r = guard(url)
    expect(r.status).not.toBe(0)
    expect(r.stdout + r.stderr).not.toContain(PW)
  })
  // A strong random password with special characters, percent-encoded as Step 4 of the guide explains
  // (Python's quote(safe='') and the browser's encodeURIComponent give these two forms).
  const RAW = `Zq7!@#$%^&*()-_=+[]{};:,.<>/?|~ x'"\\`
  const pyEncoded = encodeURIComponent(RAW).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
  const withPw = (pw: string) => `postgresql://postgres.exampleref:${pw}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`
  it.runIf(hasPsql).each([
    ['Python quote(safe="")', pyEncoded],
    ['browser encodeURIComponent', encodeURIComponent(RAW)],
  ])('accepts a strong password with special characters encoded by %s, and never prints it', (_l, enc) => {
    const r = guard(withPw(enc))
    expect(r.status).toBe(0)
    expect(r.stdout + r.stderr).not.toContain(enc)
    expect(r.stdout + r.stderr).not.toContain(RAW)
  })
  it.each([
    ['an unencoded @', 'ab@cd'],
    ['an unencoded :', 'ab:cd'],
    ['an unencoded %', 'ab%zz'],
    ['an unencoded space', 'ab cd'],
    ['an unencoded #', 'ab#cd'],
    ['an unencoded ?', 'ab?cd'],
    ['an unencoded /', 'ab/cd'],
    ['the whole raw password', RAW],
  ])('refuses a password with %s, pointing to the guide, without printing it', (_l, pw) => {
    const r = guard(withPw(pw))
    expect(r.status).not.toBe(0)
    expect(r.stdout).toMatch(/percent-encode|not percent-encoded|valid connection URI|exactly one host|supabase\.co/)
    expect(r.stdout + r.stderr).not.toContain(pw)
  })
  it.runIf(hasPsql)('never prints the password when the string is accepted', () => {
    const r = guard(good)
    expect(r.stdout + r.stderr).not.toContain(PW)
  })
  it('refuses a CA value that is not a certificate', () => {
    expect(guard(good, { SUPABASE_SSL_ROOT_CERT: 'hello' }).status).not.toBe(0)
  })
  it('refuses a CA value whose middle was lost in copying', () => {
    const r = guard(good, { SUPABASE_SSL_ROOT_CERT: '-----BEGIN CERTIFICATE-----\n-----END CERTIFICATE-----' })
    expect(r.status).not.toBe(0)
    expect(r.stdout).toContain('Delete the variable')
  })
  it('the repository copy of the Supabase root CA has the pinned fingerprint', () => {
    const fp = spawnSync('openssl', ['x509', '-in', 'supabase/certs/supabase-root-2021-ca.crt', '-noout', '-fingerprint', '-sha256'], { encoding: 'utf8' }).stdout
    expect(fp.trim().split('=')[1]).toBe('80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA')
  })
  it('the files check refuses a commit or fingerprint that differs from the plan', () => {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
    const base = {
      PATH: process.env.PATH ?? '', MIGRATION: wf.env.MIGRATION, CHECK: wf.env.CHECK, SHA: head, PLAN_COMMIT: head,
      EXPECTED_MIGRATION_SHA256: sha(wf.env.MIGRATION), EXPECTED_CHECK_SHA256: sha(wf.env.CHECK),
      PLAN_MIG: sha(wf.env.MIGRATION), PLAN_CHECK: sha(wf.env.CHECK),
    }
    const run = (env: Record<string, string>) => spawnSync('bash', ['.github/scripts/db-guard.sh', 'files'], { encoding: 'utf8', env }).status
    expect(run(base)).toBe(0)
    expect(run({ ...base, PLAN_COMMIT: '0'.repeat(40) })).not.toBe(0)
    expect(run({ ...base, SHA: '0'.repeat(40) })).not.toBe(0)
    expect(run({ ...base, PLAN_MIG: '0'.repeat(64) })).not.toBe(0)
    expect(run({ ...base, EXPECTED_MIGRATION_SHA256: '0'.repeat(64) })).not.toBe(0)
    expect(run({ ...base, PLAN_CHECK: '0'.repeat(64) })).not.toBe(0)
  })
})

describe('keep-alive workflow', () => {
  const ka = parse(readFileSync('.github/workflows/supabase-keepalive.yml', 'utf8'))
  it('runs on a schedule at least twice a week, with no token permissions and no secrets', () => {
    expect(ka.on.schedule[0].cron).toMatch(/ \* \* [0-6](,[0-6])+$/)
    expect(ka.permissions).toEqual({})
    expect(JSON.stringify(ka)).not.toMatch(/secrets\./)
    expect(JSON.stringify(ka)).not.toMatch(/SUPABASE_DB_URL/)
  })
})

