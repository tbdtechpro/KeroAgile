// Layout and keyboard check for the web UI, driven by a real browser.
//
//   node web/scripts/layout-check.mjs http://127.0.0.1:17432 [--shots <dir>]
//
// Run it against the demo board (web/scripts/demo-board.sh). It signs in as
// the demo user, opens project DM and checks, at 1280x800 and 1920x1009, that
// the page does not scroll sideways, that the three panels sit inside the
// window, that Done starts collapsed, that j moves the selection, that Tab
// moves between panels, that c copies the ID, that a thumbnail opens a
// full-size viewer and Escape closes it, that Add synced project closes on
// Escape and gives focus back, that the sidebar keeps BOARD on screen with 31
// projects, and that selecting a ticket in an expanded Done leaves the page
// where it was, with all five headings present; at 960x800 that the panels
// stack with a readable detail. Exits 0 when every check holds, 1 otherwise.
// With --shots it also saves screenshots.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const args = process.argv.slice(2)
const shotsAt = args.indexOf('--shots')
const shotsDir = shotsAt >= 0 ? args[shotsAt + 1] : null
const url = args.find((a, i) => !a.startsWith('--') && (shotsAt < 0 || i !== shotsAt + 1))
const base = (url ?? 'http://127.0.0.1:17432').replace(/\/$/, '')
const SIZES = [[1280, 800], [1920, 1009]]
const USER = 'demo'
const PASSWORD = 'demo-password'
const STATUSES = ['Backlog', 'Todo', 'In Progress', 'Review', 'Done']

let failures = 0
function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`)
}

// Runs one check; a missing element or timeout is a failure, not a crash.
async function step(name, fn) {
  try {
    const r = await fn()
    if (typeof r === 'boolean') check(name, r)
    else if (r) check(name, r.ok, r.detail)
  } catch (e) {
    check(name, false, String(e.message ?? e).split('\n')[0])
  }
}

function inside(box, w, h) {
  return !!box && box.width > 0 && box.height > 0 && box.x >= 0 && box.y >= 0 &&
    box.x + box.width <= w + 0.5 && box.y + box.height <= h + 0.5
}

async function login(page) {
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
  await page.getByPlaceholder('User ID').fill(USER)
  await page.getByPlaceholder('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /sign in/i }).click()
  await page.getByPlaceholder('Password').waitFor({ state: 'detached', timeout: 8000 })
}

async function openBoard(page, path = '/p/DM') {
  await page.goto(base + path, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-testid="board-row"]').first().waitFor({ timeout: 8000 })
}

const shownId = page => page.getByRole('button', { name: /^Copy [A-Z0-9]+-\d+$/ }).first().getAttribute('aria-label').then(s => s.replace('Copy ', ''))

async function run(size) {
  const browser = await chromium.launch()
  try {
    await checks(browser, size)
  } catch (e) {
    check(`${size.join('x')} checks ran to the end`, false, String(e.message ?? e).split('\n')[0])
  } finally {
    await browser.close()
  }
}

async function checks(browser, [w, h]) {
  console.log(`\n== ${w}x${h}`)
  const context = await browser.newContext({ viewport: { width: w, height: h }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await login(page)
  } catch (e) {
    check('sign in', false, String(e.message).split('\n')[0])
    return
  }
  // A board that does not list its rows is a failure, but the layout checks still run.
  await step('project DM lists its tickets', () => openBoard(page).then(() => true))

  await step('page does not scroll sideways', async () => {
    const m = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    return { ok: m[0] <= m[1], detail: `scrollWidth ${m[0]} > innerWidth ${m[1]}` }
  })
  for (const [name, id] of [['sidebar', 'project-sidebar'], ['board', 'board-list'], ['detail', 'detail-panel']]) {
    await step(`${name} panel is inside the window`, async () => {
      const box = await page.locator(`[data-testid="${id}"]`).boundingBox({ timeout: 3000 })
      return { ok: inside(box, w, h), detail: JSON.stringify(box) }
    })
  }
  await step('detail panel is at least 400 px wide', async () => {
    const box = await page.locator('[data-testid="detail-panel"]').boundingBox({ timeout: 3000 })
    return { ok: !!box && box.width >= 400, detail: `width ${box?.width}` }
  })
  await step('page does not scroll down', async () => {
    const m = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight])
    return { ok: m[0] <= m[1], detail: `scrollHeight ${m[0]} > innerHeight ${m[1]}` }
  })
  await step('sidebar lists every project', async () =>
    (await page.locator('[data-testid="project-row"]').count()) >= 30)
  // With 31 projects only the rows scroll: BOARD and the buttons under it stay on screen.
  await step('BOARD summary and Add synced project are on screen with 31 projects', async () => {
    const sb = await page.locator('[data-testid="project-sidebar"]').boundingBox({ timeout: 3000 })
    const summary = await page.locator('[data-testid="board-summary"]').boundingBox({ timeout: 3000 })
    const add = await page.getByText('+ Add synced project').boundingBox({ timeout: 3000 })
    const within = b => !!b && !!sb && b.y >= sb.y && b.y + b.height <= sb.y + sb.height + 0.5
    return { ok: inside(summary, w, h) && within(summary) && inside(add, w, h) && within(add), detail: `sidebar ${JSON.stringify(sb)} summary ${JSON.stringify(summary)} add ${JSON.stringify(add)}` }
  })
  await step('the unfiled-files list opens inside the window', async () => {
    await page.getByRole('button', { name: /Unfiled files/ }).click({ timeout: 3000 })
    const pop = page.locator('[data-testid="unfiled-popover"]')
    await pop.waitFor({ timeout: 3000 })
    const box = await pop.boundingBox()
    await page.getByRole('button', { name: /Unfiled files/ }).click()
    await pop.waitFor({ state: 'detached', timeout: 3000 })
    return { ok: inside(box, w, h) && box.height >= 80, detail: JSON.stringify(box) }
  })
  await step('the selected project stays in view after 25 x j in the sidebar', async () => {
    const sidebar = page.locator('[data-testid="project-sidebar"]')
    await sidebar.focus({ timeout: 3000 })
    for (let i = 0; i < 25; i++) await page.keyboard.press('j')
    await page.waitForTimeout(300)
    const r = await page.evaluate(() => {
      const list = document.querySelector('[data-testid="sidebar-rows"]').getBoundingClientRect()
      const sel = [...document.querySelectorAll('[data-testid="project-row"]')].find(b => b.textContent.includes('▶'))
      const s = sel?.getBoundingClientRect()
      return { list: [list.top, list.bottom], row: s ? [s.top, s.bottom] : null, name: sel?.textContent }
    })
    const ok = !!r.row && r.row[0] >= r.list[0] - 0.5 && r.row[1] <= r.list[1] + 0.5 && r.row[1] <= h
    return { ok, detail: JSON.stringify(r) }
  })
  await openBoard(page).catch(() => {})
  await step('Done is collapsed', async () => {
    const rows = await page.locator('[data-status="done"] [data-testid="board-row"]').count()
    return { ok: rows === 0 && (await page.locator('[data-status="done"]').count()) === 1, detail: `${rows} Done rows shown` }
  })

  // j moves the selection and the detail follows.
  await step('j changes the ticket shown in the detail', async () => {
    const board = page.locator('[data-testid="board-list"]')
    await board.focus({ timeout: 3000 })
    const before = await shownId(page)
    await page.keyboard.press('j')
    await page.waitForFunction(b => !document.querySelector(`[aria-label="Copy ${b}"]`), before, { timeout: 3000 })
    const after = await shownId(page)
    return { ok: after !== before, detail: `${before} -> ${after}` }
  })

  // Tab from a focused panel container moves to the next panel.
  await step('Tab moves from the board to the detail panel', async () => {
    await page.locator('[data-testid="board-list"]').focus({ timeout: 3000 })
    await page.keyboard.press('Tab')
    const p = await page.evaluate(() => document.activeElement?.getAttribute('data-panel'))
    return { ok: p === 'detail', detail: `focus is in ${p}` }
  })
  await step('Tab moves from the sidebar to the board', async () => {
    await page.locator('[data-testid="project-sidebar"]').focus({ timeout: 3000 })
    await page.keyboard.press('Tab')
    const p = await page.evaluate(() => document.activeElement?.getAttribute('data-panel'))
    return { ok: p === 'board', detail: `focus is in ${p}` }
  })

  // c copies the ID (the browser has a clipboard here).
  await step('c copies the ticket ID', async () => {
    await page.locator('[data-testid="board-list"]').focus({ timeout: 3000 })
    const id = await shownId(page)
    await page.keyboard.press('c')
    await page.getByText(`Copied ${id}`).first().waitFor({ timeout: 3000 })
    const text = await page.evaluate(() => navigator.clipboard.readText())
    return { ok: text === id, detail: `clipboard holds "${text}", expected "${id}"` }
  })

  // Over plain http from another machine there is no clipboard API: c selects the ID instead.
  await step('c selects the ID where there is no clipboard', async () => {
    const p2 = await context.newPage()
    await p2.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }))
    await openBoard(p2)
    await p2.locator('[data-testid="board-list"]').focus({ timeout: 3000 })
    const id = await shownId(p2)
    await p2.keyboard.press('c')
    await p2.getByText(`Selected ${id}`).first().waitFor({ timeout: 3000 })
    const sel = await p2.evaluate(() => {
      const f = document.getElementById('ka-copy-field')
      return f ? f.value.slice(f.selectionStart, f.selectionEnd) : null
    })
    await p2.close()
    return { ok: sel === id, detail: `selected "${sel}", expected "${id}"` }
  })

  // The ticket with files: thumbnail, full-size viewer, Escape.
  await openBoard(page, '/p/DM/DM-016').catch(() => {})
  await step('a thumbnail opens the full-size viewer and Escape closes it', async () => {
    const thumb = page.getByRole('button', { name: /Open .* full size/ }).first()
    await thumb.waitFor({ timeout: 8000 })
    await page.waitForFunction(() => {
      const i = document.querySelector('[data-testid="detail-panel"] img')
      return i && i.complete && i.naturalWidth > 0
    }, null, { timeout: 8000 })
    if (shotsDir) await shoot(page, w, h, 'board-ticket')
    await thumb.click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor({ timeout: 3000 })
    const big = await dialog.locator('img').evaluate(i => i.naturalWidth > 0)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached', timeout: 3000 })
    return { ok: big, detail: 'full-size image did not load' }
  })
  await step('Add synced project opens, Escape closes it, and the sidebar has focus again', async () => {
    await page.getByText('+ Add synced project').click({ timeout: 3000 })
    const dialog = page.getByRole('dialog', { name: 'Add synced project' })
    await dialog.waitFor({ timeout: 3000 })
    if (shotsDir) await shoot(page, w, h, 'add-synced-project')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached', timeout: 3000 })
    const p = await page.evaluate(() => document.activeElement?.getAttribute('data-panel'))
    return { ok: p === 'sidebar', detail: `focus is in ${p}` }
  })

  // With Done expanded and a Done ticket selected, no section heading leaves the screen.
  await openBoard(page).catch(() => {})
  await step('selecting a Done ticket keeps the five headings and the page in place', async () => {
    await page.locator('[data-testid="board-list"]').focus({ timeout: 3000 })
    await page.keyboard.press('z')
    const row = page.locator('[data-status="done"] [data-testid="board-row"]').first()
    await row.waitFor({ timeout: 3000 })
    await row.click()
    const headings = page.locator('[data-testid="section-heading"]')
    const names = (await headings.allInnerTexts()).join('|')
    const all = (await headings.count()) === 5 && STATUSES.every(s => names.includes(s))
    // The list scrolls inside its panel, so a long board keeps the early
    // headings above the fold; what must not happen is the whole page
    // scrolling (the header and panel borders leave the window) or the
    // selected row ending up outside its panel.
    const m = await page.evaluate(() => [scrollY, document.documentElement.scrollHeight, innerHeight])
    const sel = await row.boundingBox()
    const panel = await page.locator('[data-testid="board-list"]').boundingBox()
    const rowIn = !!sel && !!panel && sel.y >= panel.y - 1 && sel.y + sel.height <= panel.y + panel.height + 1
    const lastHeading = inside(await headings.nth(4).boundingBox(), w, h)
    return {
      ok: all && m[0] === 0 && m[1] <= m[2] && rowIn && lastHeading,
      detail: `headings ${await headings.count()}, scrollY ${m[0]}, page ${m[1]}/${m[2]}, row in panel ${rowIn}, Done heading on screen ${lastHeading}`,
    }
  })

  check('no page errors', errors.length === 0, errors.join('; '))
}

// Below 1024 px the panels stack, so the detail keeps a readable width.
async function stacked([w, h]) {
  console.log(`\n== ${w}x${h} (stacked)`)
  const browser = await chromium.launch()
  try {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage()
    await login(page)
    await openBoard(page)
    await step('page does not scroll sideways', async () => {
      const m = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
      return { ok: m[0] <= m[1], detail: `scrollWidth ${m[0]} > innerWidth ${m[1]}` }
    })
    await step('the detail panel sits under the board, at least 400 px wide', async () => {
      const board = await page.locator('[data-testid="board-list"]').boundingBox({ timeout: 3000 })
      const detail = await page.locator('[data-testid="detail-panel"]').boundingBox({ timeout: 3000 })
      const ok = !!board && !!detail && detail.width >= 400 && detail.y >= board.y + board.height - 0.5
      return { ok, detail: `board ${JSON.stringify(board)} detail ${JSON.stringify(detail)}` }
    })
  } catch (e) {
    check(`${w}x${h} board opens`, false, String(e.message).split('\n')[0])
  } finally {
    await browser.close()
  }
}

async function shoot(page, w, h, name) {
  mkdirSync(shotsDir, { recursive: true })
  await page.screenshot({ path: `${shotsDir}/${name}-${w}x${h}.png` })
}

for (const size of SIZES) await run(size)
await stacked([960, 800])
console.log(failures === 0 ? '\nlayout check: PASS' : `\nlayout check: FAIL (${failures} failing)`)
process.exit(failures === 0 ? 0 : 1)
