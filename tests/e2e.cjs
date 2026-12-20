// End-to-end workflow test. Run `npm run build && npm run preview` (port 4173), then `npm run e2e`.
// Dates: the browser clock starts at the suite's reference date (2026-12-19, local noon) and then runs
// normally, so date assertions give the same result on any day the suite is run.
// The app must be built with VITE_ALLOW_LOCAL_MODE=true (device-only test accounts).
const REF_TIME = new Date(2026, 11, 19, 12, 0, 0)
const { chromium, devices } = require('playwright')
const URL = process.env.DAYFLOW_URL || 'http://localhost:4173'
const SHOT = (process.env.SHOT_DIR || require('os').tmpdir()) + '/'
let pass = 0, fail = 0
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m) } else { fail++; console.log('  ✗', m) } }
const data = async p => { await p.waitForTimeout(250); return p.evaluate(() => { const id = localStorage.getItem('dayflow:session'); return JSON.parse(localStorage.getItem(`dayflow:${id}:data`) || '{}') }) }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } })
  await ctx.clock.install({ time: REF_TIME })
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errors = []
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  const step = async (name, fn) => { console.log('•', name); try { await fn() } catch (e) { fail++; console.log('  ✗ THREW', e.message.split('\n')[0]); await p.screenshot({ path: SHOT + 'fail-' + name.replace(/\W+/g, '_') + '.png' }) } }
  const quick = async (text) => { await p.keyboard.press('Escape'); await p.locator('body').click({ position: { x: 5, y: 5 } }); await p.keyboard.press('q'); await p.fill('[role=dialog] [data-testid=quick-input]', text); }

  await step('signup + onboarding', async () => {
    await p.goto(URL + '/signup'); await p.fill('[data-testid=name]', 'Ayaan Test'); await p.fill('[data-testid=email]', 'test@example.com'); await p.fill('[data-testid=password]', 'secret123')
    await p.click('[data-testid=signup-submit]'); await p.waitForURL('**/onboarding')
    ok(true, 'reached onboarding')
    await p.click('text=Continue'); await p.click('text=Build better habits'); await p.click('text=Continue'); await p.click('text=Continue')
    await p.click('button:has-text("Work")'); await p.click('[data-testid=finish-onboarding]'); await p.waitForURL(u => u.pathname.replace(/\/$/, '') === new globalThis.URL(URL).pathname.replace(/\/$/, ''))
    ok(await p.locator('text=Good').first().isVisible(), 'dashboard greeting shown')
    ok((await data(p)).projects.some(x => x.name === 'Work'), 'Work project created from onboarding')
  })
  await step('quick add with natural language', async () => {
    await quick('Study mathematics every Monday at 6 PM #Work p2 @focus')
    const chips = await p.textContent('[role=dialog] [data-testid=parse-chips]')
    ok(/Every Monday/.test(chips) && /6:00 PM/.test(chips) && /P2/.test(chips) && /Work/.test(chips) && /focus/.test(chips), 'chips: ' + chips)
    await p.click('[role=dialog] [data-testid=quick-submit]'); await p.keyboard.press('Escape')
    const d = await data(p); const t = d.tasks.find(x => x.title === 'Study mathematics')
    ok(t && t.dueDate === '2026-12-21' && t.dueTime === '18:00' && t.priority === 2 && t.recurrence?.byWeekday?.[0] === 1, 'task saved with schedule ' + JSON.stringify(t && [t.dueDate, t.dueTime, t.priority]))
    ok(t && t.projectId === d.projects.find(x => x.name === 'Work').id && d.labels.some(l => l.name === 'focus' && t.labelIds.includes(l.id)), 'project + new label linked')
  })
  await step('uncertain parse requires review', async () => {
    await quick('Gym at 6'); await p.click('[role=dialog] [data-testid=quick-submit]')
    ok(await p.locator('[data-testid=review-panel]').isVisible(), 'review panel shown for ambiguous time')
    await p.click('[data-testid=review-confirm]'); await p.keyboard.press('Escape')
    ok((await data(p)).tasks.some(t => t.title === 'Gym' && t.dueTime === '18:00'), 'confirmed as 6 PM')
  })
  await step('double submit does not duplicate', async () => {
    await quick('Buy milk today p1'); await p.locator('[role=dialog] [data-testid=quick-input]').press('Enter'); await p.fill('[role=dialog] [data-testid=quick-input]', 'Buy milk today p1'); await p.locator('[role=dialog] [data-testid=quick-input]').press('Enter'); await p.keyboard.press('Escape')
    ok((await data(p)).tasks.filter(t => t.title === 'Buy milk').length === 1, 'only one "Buy milk"')
  })
  await step('today view + complete + undo', async () => {
    await p.goto(URL + '/today'); ok(await p.locator('[data-testid=task-row]:has-text("Buy milk")').isVisible(), 'Buy milk listed in Today')
    await p.click('[role=checkbox][aria-label="Complete Buy milk"]'); await p.waitForTimeout(150)
    ok((await data(p)).tasks.find(t => t.title === 'Buy milk').completed, 'completed')
    await p.click('button:has-text("Undo")'); await p.waitForTimeout(150)
    ok(!(await data(p)).tasks.find(t => t.title === 'Buy milk').completed, 'undo reopened it')
    await p.click('[role=checkbox][aria-label="Complete Buy milk"]'); await p.waitForTimeout(200)
    await p.goto(URL + '/completed'); ok(await p.locator('text=Buy milk').isVisible(), 'appears in Completed history')
  })
  await step('recurring completion rolls forward', async () => {
    await p.goto(URL + '/all'); await p.click('[role=checkbox][aria-label="Complete Study mathematics"]'); await p.waitForTimeout(200)
    let t = (await data(p)).tasks.find(x => x.title === 'Study mathematics')
    ok(t.dueDate === '2026-12-28' && !t.completed && t.recurrence, 'next occurrence 2026-12-28, schedule kept')
    await p.click('[role=checkbox][aria-label="Complete Study mathematics"]'); await p.waitForTimeout(200)
    t = (await data(p)).tasks.find(x => x.title === 'Study mathematics')
    ok(t.dueDate === '2027-01-04' && t.completedCount === 2, 'second completion → 2027-01-04')
    ok((await data(p)).completions.filter(c => c.taskId === t.id).length === 2, '2 history entries')
  })
  await step('task detail: subtasks, comment, reminder, reorder', async () => {
    await p.click('button[aria-label="Open Study mathematics"]')
    for (const s of ['Algebra', 'Geometry', 'Calculus']) { await p.fill('[data-testid=subtask-input]', s); await p.press('[data-testid=subtask-input]', 'Enter') }
    ok((await p.locator('[data-testid=subtasks] input[aria-label="Subtask title"]').count()) === 3, '3 subtasks')
    await p.locator('button[aria-label="Move subtask up"]').nth(2).click(); await p.waitForTimeout(100)
    const titles = await p.locator('[data-testid=subtasks] input[aria-label="Subtask title"]').evaluateAll(els => els.map(e => e.value))
    ok(titles.join() === 'Algebra,Calculus,Geometry', 'reordered: ' + titles.join())
    await p.click('[role=dialog] [role=checkbox][aria-label="Complete Algebra"]')
    await p.fill('input[placeholder="Write a comment…"]', 'Focus on chapter 4'); await p.click('button:has-text("Post")')
    await p.selectOption('select[aria-label="Add reminder relative to due time"]', '30')
    const t = (await data(p)).tasks.find(x => x.title === 'Study mathematics')
    ok(t.comments.length === 1 && t.reminders.some(r => r.minutesBefore === 30), 'comment + reminder saved')
    await p.keyboard.press('Escape')
  })
  await step('persistence after refresh', async () => {
    await p.reload(); await p.goto(URL + '/all')
    ok(await p.locator('text=Study mathematics').first().isVisible(), 'task survives refresh'); ok(await p.locator('text=1/3').first().isVisible(), 'subtask progress 1/3 survives')
  })
  let workId
  await step('project: sections, 4 views, move', async () => {
    const d = await data(p); workId = d.projects.find(x => x.name === 'Work').id
    await p.goto(URL + '/project/' + workId)
    await p.click('text=+ Add section'); await p.fill('input[placeholder="Section name"]', 'Next up'); await p.click('button:has-text("Add"):not([data-testid])')
    ok(await p.locator('text=Next up').isVisible(), 'section created')
    await p.click('button[aria-label="Actions for Study mathematics"]'); await p.click('text=Move to…'); await p.locator('[role=dialog] select').nth(1).selectOption({ label: 'Next up' }); await p.click('button:has-text("Move")')
    let t = (await data(p)).tasks.find(x => x.title === 'Study mathematics'); ok(t.sectionId === (await data(p)).sections[0].id, 'moved into section')
    await p.click('button:has-text("Board")'); ok(await p.locator('[data-testid=board-card]:has-text("Study mathematics")').isVisible(), 'board shows task')
    await p.click('button:has-text("Table")'); ok(await p.locator('[data-testid=table] input[aria-label=Title]').first().isVisible(), 'table shows task')
    await p.locator('[data-testid=table] input[aria-label="Due date"]').first().fill('2027-01-06'); await p.waitForTimeout(200)
    t = (await data(p)).tasks.find(x => x.title === 'Study mathematics'); ok(t.dueDate === '2027-01-06', 'date changed via table')
    await p.click('button:has-text("Calendar")'); await p.click('button[aria-label="Next month"]'); ok(await p.locator('button:has-text("Study mathematics")').first().isVisible(), 'calendar view shows it in January')
    await p.click('button:has-text("List")')
  })
  await step('drag and drop between board columns', async () => {
    await quick('Write report #Work'); await p.click('[role=dialog] [data-testid=quick-submit]'); await p.keyboard.press('Escape')
    await p.goto(URL + '/project/' + workId); await p.click('button:has-text("Board")')
    const card = p.locator('[data-testid=board-card]:has-text("Write report")'); const col = p.locator('div.w-\\[290px\\]:has-text("Next up")')
    await card.dragTo(col); await p.waitForTimeout(200)
    const d = await data(p); ok(d.tasks.find(t => t.title === 'Write report').sectionId === d.sections[0].id, 'dragged card into "Next up" section')
    await p.click('button:has-text("List")')
  })
  await step('filters and labels', async () => {
    await p.goto(URL + '/filters'); await p.click('[data-testid=new-filter]'); await p.fill('[data-testid=filter-name]', 'Important'); await p.click('[data-testid=filter-query]'); await p.keyboard.type('(p1 | p2) & !completed', { delay: 25 })
    ok(await p.inputValue('[data-testid=filter-name]') === 'Important' && await p.inputValue('[data-testid=filter-query]') === '(p1 | p2) & !completed', 'typing in a dialog\'s second field stays in that field')
    await p.click('[data-testid=filter-save]'); await p.click('text=Important'); ok(await p.locator('text=Study mathematics').first().isVisible(), 'saved filter returns matching task')
    await p.goto(URL + '/filters'); await p.click('[data-testid=new-label]'); await p.fill('[data-testid=label-name]', 'waiting'); await p.click('[data-testid=label-save]')
    ok((await data(p)).labels.some(l => l.name === 'waiting'), 'label created')
  })
  await step('upcoming reflects date change', async () => {
    await p.goto(URL + '/upcoming'); await p.click('button:has-text("Month")'); await p.click('button[aria-label="Next month"]')
    ok(await p.locator('button:has-text("Study mathematics")').first().isVisible(), 'Upcoming month shows new date')
  })
  await step('delete project safely (move to inbox)', async () => {
    await p.goto(URL + '/project/' + workId); await p.click('button[aria-label="Project actions"]'); await p.click('text=Delete project…')
    ok(await p.locator('button:has-text("Move tasks to Inbox")').isVisible(), 'consequences explained with choices')
    await p.click('button:has-text("Move tasks to Inbox")'); await p.waitForURL('**/inbox')
    const d = await data(p); ok(!d.projects.some(x => x.name === 'Work') && d.tasks.find(t => t.title === 'Study mathematics').projectId === null && d.tasks.filter(t => t.parentId).every(t => t.projectId === null), 'tasks + subtasks moved to Inbox')
    ok(await p.locator('text=Study mathematics').first().isVisible(), 'visible in Inbox')
  })
  await step('calendar event', async () => {
    await p.goto(URL + '/calendar'); await p.click('button:has-text("Week")'); await p.click('[data-testid=new-event]'); await p.fill('[data-testid=event-title]', 'Dentist')
    await p.click('label:has-text("All day") input'); await p.fill('[data-testid=event-start]', '14:00'); await p.click('[data-testid=event-save]')
    ok(await p.locator('button:has-text("Dentist")').first().isVisible(), 'event in week view')
    await p.click('button:has-text("Agenda")'); ok(await p.locator('text=Dentist').first().isVisible(), 'event in agenda')
  })
  await step('habit', async () => {
    await p.goto(URL + '/habits'); await p.click('[data-testid=new-habit]'); await p.fill('[data-testid=habit-name]', 'Read 20 pages'); await p.click('[data-testid=habit-save]')
    await p.locator('button[aria-label="Read 20 pages on 2026-12-19: not done"]:visible').click(); await p.waitForTimeout(100)
    ok((await data(p)).habitLogs.length === 1, 'checked today'); ok(await p.locator('[data-testid=habit-row]:has-text("1")').isVisible(), 'streak shows')
  })
  await step('notes → tasks', async () => {
    await p.goto(URL + '/notes'); await p.click('[data-testid=new-note]'); await p.fill('[data-testid=note-title]', 'Trip ideas'); await p.click('[data-testid=note-body]')
    await p.keyboard.type('Packing'); await p.keyboard.press('Enter'); await p.click('button[aria-label="Bulleted list"]'); await p.keyboard.type('Book hotel'); await p.keyboard.press('Enter'); await p.keyboard.type('Renew passport'); await p.waitForTimeout(800)
    await p.click('[data-testid=note-to-tasks]'); await p.click('[data-testid=convert-confirm]')
    const d = await data(p); ok(d.tasks.some(t => t.title === 'Book hotel' && t.noteId) && d.tasks.some(t => t.title === 'Renew passport'), 'list items became linked tasks')
    ok(d.notes[0].html.includes('Renew passport'), 'note body saved')
  })
  await step('finance', async () => {
    await p.goto(URL + '/finance'); await p.click('[data-testid=new-tx]'); await p.fill('[data-testid=tx-amount]', '42.5'); await p.selectOption('[data-testid=tx-category]', 'Food'); await p.click('[data-testid=tx-save]')
    ok(await p.locator('text=not a verified bank balance').isVisible(), 'balance disclaimer visible'); ok(await p.locator('text=-$42.50').first().isVisible() || await p.locator('text=$42.50').first().isVisible(), 'amount reflected')
  })
  await step('goals', async () => {
    await p.goto(URL + '/goals'); await p.click('[data-testid=new-goal]'); await p.fill('[data-testid=goal-title]', 'Finish course'); await p.fill('[data-testid=milestone-input]', 'Module 1'); await p.press('[data-testid=milestone-input]', 'Enter'); await p.fill('[data-testid=milestone-input]', 'Module 2'); await p.press('[data-testid=milestone-input]', 'Enter'); await p.click('[data-testid=goal-save]')
    await p.click('[data-testid=goal-card] button:has-text("Module 1")'); ok(await p.locator('[data-testid=goal-card]:has-text("50%")').isVisible(), 'milestone progress 50%')
  })
  await step('assistant', async () => {
    await p.goto(URL + '/assistant'); await p.fill('[data-testid=assistant-input]', 'Summarize my workload'); await p.press('[data-testid=assistant-input]', 'Enter')
    ok(await p.locator('text=Workload summary').isVisible(), 'workload summary')
    await p.fill('[data-testid=assistant-input]', 'add: Call bank tomorrow 10am p2; Pay rent every month on the 1st'); await p.press('[data-testid=assistant-input]', 'Enter')
    await p.click('button:has-text("Add 2 tasks")'); const d = await data(p); ok(d.tasks.some(t => t.title === 'Call bank' && t.dueTime === '10:00') && d.tasks.some(t => t.title === 'Pay rent' && t.recurrence), 'assistant created tasks after confirmation')
  })
  await step('analytics + dashboard + palette search', async () => {
    await p.goto(URL + '/analytics'); ok(await p.locator('text=Tasks completed per day').waitFor().then(() => true, () => false), 'analytics renders')
    await p.goto(URL + '/'); await p.locator('text=Customize').waitFor(); await p.keyboard.press('Control+k'); await p.fill('[data-testid=palette-input]', 'hotel'); ok(await p.locator('[role=option]:has-text("Book hotel")').isVisible(), 'palette finds task'); await p.keyboard.press('Escape')
    await p.screenshot({ path: SHOT + 'desktop-dashboard.png' })
    await p.goto(URL + '/today'); await p.screenshot({ path: SHOT + 'desktop-today.png' })
    await p.goto(URL + '/calendar'); await p.click('button:has-text("Week")'); await p.screenshot({ path: SHOT + 'desktop-calendar.png' })
  })
  await step('offline reload (service worker)', async () => {
    await p.goto(URL + '/'); await p.waitForTimeout(1500); await p.reload(); await p.waitForTimeout(500)
    await ctx.setOffline(true); await p.goto(URL + '/inbox').catch(() => {}); await p.waitForTimeout(500)
    ok(await p.locator('text=Inbox').first().isVisible(), 'app loads offline')
    await quick('Offline task'); await p.click('[role=dialog] [data-testid=quick-submit]'); await p.keyboard.press('Escape')
    ok((await data(p)).tasks.some(t => t.title === 'Offline task'), 'task created offline'); await ctx.setOffline(false)
  })
  await step('mobile layout', async () => {
    const m = await b.newContext({ ...devices['iPhone 13'] }); await m.clock.install({ time: REF_TIME }); const mp = await m.newPage()
    const state = await p.evaluate(() => JSON.stringify(localStorage)); await mp.goto(URL + '/login'); await mp.evaluate(s => { const o = JSON.parse(s); for (const k in o) localStorage.setItem(k, o[k]) }, state)
    await mp.goto(URL + '/today'); await mp.waitForTimeout(300)
    ok(await mp.locator('[data-testid=mobile-add]').isVisible(), 'mobile bottom nav visible'); await mp.screenshot({ path: SHOT + 'mobile-today.png' })
    await mp.tap('[data-testid=mobile-add]'); await mp.fill('[role=dialog] [data-testid=quick-input]', 'Mobile task tomorrow'); await mp.tap('[role=dialog] [data-testid=quick-submit]')
    await mp.screenshot({ path: SHOT + 'mobile-quickadd.png' }); ok(await mp.evaluate(() => { const id = localStorage.getItem('dayflow:session'); return JSON.parse(localStorage.getItem(`dayflow:${id}:data`)).tasks.some(t => t.title === 'Mobile task') }), 'task added on mobile'); await mp.keyboard.press('Escape')
    await mp.tap('button[aria-label="Open menu"]'); await mp.waitForTimeout(200); await mp.screenshot({ path: SHOT + 'mobile-menu.png' })
    await mp.goto(URL + '/calendar'); await mp.screenshot({ path: SHOT + 'mobile-calendar.png' }); await m.close()
  })
  await step('export + delete account', async () => {
    await p.goto(URL + '/settings'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-testid=export-json]')]); ok(dl.suggestedFilename().endsWith('.json'), 'export downloads')
    await p.click('[data-testid=delete-account]'); await p.click('button:has-text("Delete forever")'); await p.waitForURL('**/signup')
    ok(await p.evaluate(() => !Object.keys(localStorage).some(k => /dayflow:[0-9a-f-]{36}:data/.test(k)) && JSON.parse(localStorage.getItem('dayflow:accounts')).length === 0), 'account + data erased')
  })
  console.log(`\n${pass} passed, ${fail} failed`); console.log('console errors:', errors.length ? errors.slice(0, 10) : 'none')
  await b.close()
})()
