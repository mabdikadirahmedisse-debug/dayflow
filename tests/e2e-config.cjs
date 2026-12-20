// Browser checks for the two kinds of non-development build (no Supabase contacted):
//  UNCONFIGURED_URL  build with no Supabase variables → "not connected" screen; no way to create a
//                    device-only account on any route.
//  CLOUD_URL         build with a (placeholder) cloud configuration → normal sign-in page, no
//                    development-mode note, no device-only account created on submit.
// Usage: UNCONFIGURED_URL=http://localhost:4201/dayflow CLOUD_URL=http://localhost:4202/dayflow node tests/e2e-config.cjs
const { chromium } = require('playwright')
let pass = 0, fail = 0
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m) } else { fail++; console.log('  ✗', m) } }
;(async () => {
  const b = await chromium.launch()
  const errors = []
  const page = async () => { const ctx = await b.newContext(); const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); return p }

  if (process.env.UNCONFIGURED_URL) {
    console.log('• build without Supabase configuration')
    const p = await page(), U = process.env.UNCONFIGURED_URL
    for (const route of ['/', '/signup', '/login', '/today', '/forgot', '/reset']) {
      await p.goto(U + route)
      const shown = await p.locator('[data-testid=not-connected]').waitFor().then(() => true, () => false)
      ok(shown && await p.locator('[data-testid=signup-submit], [data-testid=login-submit]').count() === 0, `${route}: "not connected" screen, no sign-up/sign-in form`)
    }
    const stored = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('dayflow:accounts') || k === 'dayflow:session'))
    ok(stored.length === 0, 'no device-only account or session was created')
  }

  if (process.env.CLOUD_URL) {
    console.log('• build with cloud configuration (placeholder project, never contacted for sign-in here)')
    const p = await page(), C = process.env.CLOUD_URL
    await p.route('**/*.supabase.co/**', r => r.abort()) // keep the test offline from any real service
    await p.goto(C + '/login')
    ok(await p.locator('[data-testid=login-submit]').isVisible(), 'sign-in page is shown')
    ok(await p.locator('[data-testid=dev-mode-note]').count() === 0, 'no development-mode note')
    ok(await p.locator('text=Continue with Google').count() === 0, 'Google button hidden unless VITE_GOOGLE_SIGN_IN=true')
    await p.goto(C + '/today')
    const redirected = await p.waitForURL(u => u.pathname.endsWith('/login'), { timeout: 8000 }).then(() => true, () => false)
    ok(redirected, 'signed-out visitors are sent to sign-in (ended at ' + new URL(p.url()).pathname + ')')
    await p.goto(C + '/signup'); await p.fill('[data-testid=name]', 'Test'); await p.fill('[data-testid=email]', 'test@example.com'); await p.fill('[data-testid=password]', 'secret123')
    await p.click('[data-testid=signup-submit]'); await p.waitForTimeout(1500)
    const stored = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('dayflow:accounts') || k === 'dayflow:session'))
    ok(stored.length === 0, 'sign-up goes to the cloud only: no device-only account is created when the cloud is unreachable')
    ok(await p.locator('[role=alert]').isVisible(), 'the unreachable cloud is reported as an error')
  }
  console.log(`\n${pass} passed, ${fail} failed`); console.log('page errors:', errors)
  await b.close(); process.exit(fail || errors.length ? 1 : 0)
})()
