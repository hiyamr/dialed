import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'

// Each test has its own user, so they can run in parallel.
const user = (name: string, project: string) => `${name}-${project}-${Date.now().toString(36)}`
const API = 'http://127.0.0.1:8788/api'
const as = (name: string) => ({ headers: { authorization: `Bearer dev.${name}` } })

async function signIn(page: Page, name: string) {
  await page.goto('/')
  await page.getByLabel('Name').fill(name)
  await page.getByRole('button', { name: /Sign in as/ }).click()
}
async function fillShot(page: Page, v: { grind: string; out: string; time: string; liking?: string }) {
  await page.getByRole('textbox', { name: 'Grind' }).fill(v.grind)
  await page.getByRole('textbox', { name: 'Coffee in' }).fill('18')
  await page.getByRole('textbox', { name: 'Coffee out' }).fill(v.out)
  await page.getByRole('textbox', { name: 'Time' }).fill(v.time)
  if (v.liking) {
    const liking = page.getByRole('group', { name: /How much did you like it/ })
    if (!(await liking.isVisible())) await page.getByText('Notes and extras').click()
    await liking.getByText(v.liking, { exact: true }).click()
  }
}
const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name }).click()

test('from opening a bag to comparing two shots', async ({ page }, info) => {
  await signIn(page, user('sam', info.project.name))

  await expect(page.getByRole('heading', { name: 'Let’s get you set up' })).toBeVisible()
  await page.getByRole('link', { name: 'Add beans' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('alert')).toContainText('Tap your coffee, or type the name on the bag')
  await expect(page.getByRole('searchbox', { name: 'Search coffees' })).toBeFocused()
  await page.getByRole('searchbox', { name: 'Search coffees' }).fill('Red Brick')
  await page.getByRole('button', { name: 'Use “Red Brick”' }).click()
  await page.getByLabel('Name').fill('')
  await expect(page.getByText('Enter the name on the bag, like Red Brick')).toBeVisible()
  await page.getByLabel('Name').fill('Red Brick')
  await expect(page.getByText('Enter the name on the bag, like Red Brick')).toBeHidden()
  await page.getByLabel('Roaster').fill('Square Mile')
  await page.getByLabel('Roast date').fill('2026-11-20')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByRole('heading', { name: 'What do you brew with?' })).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('searchbox', { name: 'Search machines' })).toBeFocused()
  await page.getByRole('button', { name: 'Gaggia Classic' }).click()
  await expect(page.getByRole('button', { name: 'Change machine' })).toBeFocused()
  await page.getByRole('searchbox', { name: 'Search grinders' }).fill('niche')
  await page.getByRole('searchbox', { name: 'Search grinders' }).press('Enter')
  await expect(page.getByText('Lower numbers are finer')).toBeVisible()
  await expect.poll(() => page.locator('img[src^="/gear/"]').evaluateAll((els) => (els as HTMLImageElement[]).map((i) => i.naturalWidth))).toEqual([480, 480])
  await expect(page.getByText('Step 2 of 3')).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByText('Step 3 of 3')).toBeVisible()
  await expect(page.getByText('lower is finer')).toBeVisible()
  await fillShot(page, { grind: '12', out: '36', time: '28', liking: '3' })
  const readout = page.getByTestId('readout')
  await expect(readout).toContainText('1:2')
  await expect(readout).toContainText('1.29 g/s')
  await expect(readout).not.toContainText('Extraction')
  await page.getByLabel('TDS').fill('9')
  await expect(readout).toContainText('18.0%')
  await page.getByLabel('TDS').fill('')
  await page.getByLabel(/^Some other drink/).fill('Iced oat latte')
  await page.getByLabel('How was it in the drink?').fill('Held up well against the oat milk')
  await expect(page.getByText(/similar shots/)).toBeHidden()
  await page.getByRole('button', { name: 'Save shot' }).click()
  await expect(page.getByText('In the iced oat latte')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()

  await page.reload()
  await expect(page.getByTestId('readout')).toContainText('1.29 g/s')

  await page.getByRole('link', { name: 'Pull it again' }).click()
  await page.getByRole('link', { name: 'Already made it?' }).click()
  await expect(page.locator('input[name=targetG]')).toHaveValue('36')
  await expect(page.getByRole('textbox', { name: 'Coffee in' })).toHaveValue('18')
  await page.getByRole('button', { name: 'Increase coffee out' }).click()
  await expect(page.getByRole('textbox', { name: 'Coffee out' })).toHaveValue('36')
  await page.getByRole('button', { name: 'Decrease grind' }).click()
  await expect(page.getByRole('textbox', { name: 'Grind' })).toHaveValue('11')
  await fillShot(page, { grind: '11', out: '36', time: '31', liking: '4' })
  await page.waitForTimeout(800) // drafts save after half a second
  await page.reload()
  await expect(page.getByText('Picked up where you left off.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Grind' })).toHaveValue('11')
  await expect(page.getByRole('textbox', { name: 'Time' })).toHaveValue('31')
  await page.getByRole('button', { name: 'Save shot' }).click()
  await expect(page.getByTestId('planned')).toContainText('36 g in 28 s')

  await page.getByRole('link', { name: 'Compare with the one before' }).click()
  await expect(page.getByRole('row', { name: /Grind \(changed\)/ })).toContainText('12')
  await expect(page.getByRole('row', { name: /Time \(changed\)/ })).toContainText('31 s')
  await expect(page.getByRole('row', { name: /^Coffee in/ })).not.toContainText('changed')
  await expect(page.getByRole('columnheader').last()).toContainText('You liked this one more')

  await nav(page, 'Journal')
  await expect(page.getByText('2 shots', { exact: true })).toBeVisible()
  await page.getByText('Filter by date').click()
  await page.getByLabel('From', { exact: true }).fill('2099-01-01')
  await expect(page.getByText('No shots match')).toBeVisible()
  await nav(page, 'Charts')
  await expect(page.getByText('2 shots', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Time (s)').first()).toBeVisible()

  await nav(page, 'Today')
  await expect(page.getByRole('heading', { name: 'Best so far' })).toBeVisible()
  await expect(page.getByText('2 so far, usually 29.5 s')).toBeVisible()
  await page.getByLabel('Your message').fill('This tasted sour. What should I try next?')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('[fake model] Grind one small step finer.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Ask the AI' }).getByTestId('shots-used').getByRole('link')).toHaveCount(1)
})

test('a shot saved offline is pending, then syncs exactly once', async ({ page, context, request }, info) => {
  const name = user('offline', info.project.name)
  await request.put(`${API}/beans/bean-e2e-1`, { ...as(name), data: { data: { name: 'Sweetshop', roaster: 'Square Mile', roastDate: '2026-11-20' }, opId: 'opid-e2e-bean' } })
  await request.put(`${API}/setups/setup-e2e-1`, {
    ...as(name),
    data: { data: { machine: 'Gaggia Classic', grinder: 'Eureka Mignon', grindKind: 'label', finerHint: 'towards Fine' }, opId: 'opid-e2e-setup' },
  })
  await signIn(page, name)
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()

  await context.setOffline(true)
  await nav(page, 'Make coffee')
  await page.getByRole('link', { name: 'Already made it?' }).click()
  await expect(page.getByText('finer: towards Fine')).toBeVisible()
  await fillShot(page, { grind: '2B', out: '36', time: '28' })
  await page.getByRole('button', { name: 'Save shot' }).click()
  await page.getByRole('link', { name: '1 waiting' }).click()
  await expect(page.getByText('Shot: save, waiting')).toBeVisible()
  expect((await (await request.get(`${API}/shots`, as(name))).json()).shots).toHaveLength(0)

  await context.setOffline(false)
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()
  await page.getByRole('button', { name: 'Sync now' }).click() // must not duplicate anything
  await expect(page.getByText('All saved.')).toBeVisible()
  const { shots } = await (await request.get(`${API}/shots`, as(name))).json()
  expect(shots).toHaveLength(1)
  expect(shots[0]).toMatchObject({ grind: '2B', version: 1 })

  expect((await (await request.get(`${API}/shots`, as(`${name}-x`))).json()).shots).toEqual([])
})

test('two offline edits both arrive, and a real clash with another device asks what to keep', async ({ page, context, request }, info) => {
  const name = user('clash', info.project.name)
  const bean = { name: 'Sweetshop', roaster: 'Square Mile', roastDate: '2026-11-20' }
  const put = (data: object, opId: string) => request.put(`${API}/beans/bean-clash-1`, { ...as(name), data: { data, opId } })
  const saved = async () => (await (await request.get(`${API}/state`, as(name))).json()).beans[0].name
  await put(bean, 'opid-clash-1')
  await signIn(page, name)
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()
  await nav(page, 'Shelf')
  const rename = async (from: string, to: string) => {
    await page.getByRole('link', { name: new RegExp(from) }).click()
    await page.getByLabel('Name').fill(to)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('link', { name: new RegExp(to) })).toBeVisible()
  }
  await context.setOffline(true)
  await rename('Sweetshop', 'First edit')
  await rename('First edit', 'Second edit')
  await context.setOffline(false)
  await expect.poll(saved).toBe('Second edit')
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()

  await context.setOffline(true)
  await rename('Second edit', 'Mine')
  await put({ ...bean, name: 'Theirs' }, 'opid-clash-2')
  await context.setOffline(false)
  await page.getByRole('link', { name: 'Needs a look' }).click()
  await expect(page.getByText('This was changed on another device since you edited it.')).toBeVisible()
  expect(await saved()).toBe('Theirs')
  await page.getByRole('button', { name: 'Send mine again' }).click()
  await expect.poll(saved).toBe('Mine')
})

test('a sync the server fails says so, instead of syncing forever', async ({ page }, info) => {
  await page.route('**/api/state', (r) => r.fulfill({ status: 500, json: { error: 'internal' } }))
  await signIn(page, user('down', info.project.name))
  await page.getByRole('link', { name: 'Not synced' }).click()
  await expect(page.getByText('Sync didn’t work just now.')).toBeVisible()
})

test('an export is prepared in the background and only its owner can download it', async ({ page, request }, info) => {
  const name = user('export', info.project.name)
  await signIn(page, name)
  await page.getByRole('link', { name: 'Synced' }).click()
  await page.getByRole('button', { name: 'Make an export' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click({ timeout: 15_000 })
  expect((await download).suggestedFilename()).toMatch(/^dialed-export-.*\.json$/)
  const { exports } = await (await request.get(`${API}/state`, as(name))).json()
  expect((await request.get(`${API}/exports/${exports[0].id}/download`, as(`${name}-x`))).status()).toBe(404)
})

test('keyboard: the skip link comes first', async ({ page }, info) => {
  await signIn(page, user('keys', info.project.name))
  await expect(page.getByRole('heading', { name: 'Let’s get you set up' })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
})

test('kit that is not in the catalogue can still be typed in, and its dial described', async ({ page, context, request }, info) => {
  const name = user('kit', info.project.name)
  await signIn(page, name)
  await page.goto('/setups/new')
  await page.getByRole('searchbox', { name: 'Search machines' }).fill('breville barista exp')
  await page.getByRole('button', { name: 'Sage Barista Express', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Change grinder' })).toBeVisible()
  await page.getByRole('button', { name: 'Change grinder' }).click()
  await page.getByRole('searchbox', { name: 'Search grinders' }).fill('Grandad’s Zassenhaus')
  await page.getByRole('button', { name: 'Use “Grandad’s Zassenhaus”' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByText('Letters or words').click()
  await page.getByLabel('Finer is…').fill('towards the handle')
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Let’s get you set up' })).toBeVisible()
  // The phone's id must be the one the server keeps.
  await nav(page, 'Shelf')
  const id = (await page.locator('a[href^="/setups/"]:not([href$="/new"])').getAttribute('href'))?.split('/').pop()
  await context.setOffline(false)
  await expect
    .poll(async () => (await (await request.get(`${API}/state`, as(name))).json()).setups)
    .toMatchObject([{ id, machine: 'Sage Barista Express', grinder: 'Grandad’s Zassenhaus', grindKind: 'label', finerHint: 'towards the handle' }])
})

test('Back returns to the same place in the journal, with the same filters', async ({ page, request }, info) => {
  const name = user('back', info.project.name)
  const put = (path: string, data: object) => request.put(`${API}/${path}`, { ...as(name), data: { data, opId: `opid-${path.replace(/\W/g, '-')}` } })
  await Promise.all(['Red Brick', 'Volcano'].map((bag, i) => put(`beans/bean-back-${i}`, { name: bag, roaster: 'Square Mile', roastDate: '2026-11-20' })))
  await put('setups/setup-back', { machine: 'Gaggia Classic', grinder: 'Niche Zero', grindKind: 'number', finer: 'lower' })
  for (let i = 0; i < 30; i++)
    await put(`shots/shot-back-${i}`, {
      brewedAt: new Date(Date.UTC(2026, 10, 21, 8, i)).toISOString(),
      beanId: `bean-back-${i % 2}`,
      setupId: 'setup-back',
      grind: String(i),
      doseG: 18,
      yieldG: 36,
      seconds: 28,
    })
  await signIn(page, name)
  await nav(page, 'Journal')
  await page.getByText('Volcano', { exact: true }).first().click()
  await expect(page.getByText('15 of 30 shots')).toBeVisible()
  const row = page.locator('a[href="/shots/shot-back-7"]')
  await row.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => window.scrollY)
  expect(y).toBeGreaterThan(100)
  await row.click()
  await expect(page.getByRole('heading', { name: 'Volcano' })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByText('15 of 30 shots')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
})

test('a coffee you have had before is one tap, with a fresh roast date', async ({ page, request }, info) => {
  const name = user('again', info.project.name)
  const old = { name: 'Old Faithful', roaster: 'Corner Roastery', roastDate: '2026-10-01', origin: 'Brazil', process: 'Natural', roastLevel: 'dark', tastingNotes: 'Cocoa, walnut' }
  await request.put(`${API}/beans/bean-again-1`, { ...as(name), data: { data: old, opId: 'opid-again-bean' } })
  await signIn(page, name)
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()
  await page.goto('/beans/new')
  await page.getByRole('button', { name: /Old Faithful/ }).click()
  await expect(page.getByRole('button', { name: 'Change coffee' })).toBeFocused()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('alert')).toContainText('Pick the roast date')
  await page.getByText('1 week ago').click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect
    .poll(async () => (await (await request.get(`${API}/state`, as(name))).json()).beans.find((b: { id: string }) => b.id !== 'bean-again-1'))
    .toMatchObject({ ...old, roastDate: expect.not.stringMatching(old.roastDate) })
})

test('the first shot of a bag gets a starting recipe, the timer is corrected by weighing, and no taste is needed', async ({ page, request }, info) => {
  const name = user('start', info.project.name)
  const put = (path: string, data: object) => request.put(`${API}/${path}`, { ...as(name), data: { data, opId: `opid-${path.replace(/\W/g, '-')}` } })
  const roastDate = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10)
  await put('beans/bean-start-1', { name: 'Night Shift', roaster: 'Corner Roastery', roastDate, roastLevel: 'dark' })
  await put('beans/bean-start-2', { name: 'Day Shift', roaster: 'Corner Roastery', roastDate, roastLevel: 'light' })
  // An old setup, saved without a dosing method.
  await put('setups/setup-start', { machine: 'Sage Bambino Plus', grinder: 'Sage Smart Grinder Pro', grindKind: 'number', finer: 'lower' })
  await signIn(page, name)
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()
  await page.goto('/log?bean=bean-start-1')
  await expect(page.getByRole('textbox', { name: 'Grind', exact: true })).toHaveValue('14') // 12, then two coarser for a dark roast
  await page.getByText('Change', { exact: true }).click()
  await page.getByLabel('Beans').selectOption({ label: 'Day Shift (Corner Roastery)' })
  await expect(page.getByRole('textbox', { name: 'Grind', exact: true })).toHaveValue('10')
  await expect(page.getByText('Stop at 40 g, in 25–30 s')).toBeVisible()
  await page.getByLabel('Beans').selectOption({ label: 'Night Shift (Corner Roastery)' })

  // 10 s gave 11 g, so the missing 7 g takes 6.4 s more.
  await page.getByRole('textbox', { name: 'It weighed' }).fill('11')
  await expect(page.getByText('Grind 6.4 s more')).toBeVisible()
  const done = await page.getByRole('button', { name: 'I’ve added it' }).boundingBox()
  const saveBar = await page.getByRole('button', { name: 'Save shot' }).boundingBox()
  expect((done?.y ?? 0) + (done?.height ?? Infinity)).toBeLessThanOrEqual(saveBar?.y ?? 0)
  await expect(page.getByText('7 g to go')).toBeVisible()
  await page.getByRole('button', { name: 'I’ve added it' }).click()
  await expect(page.getByRole('textbox', { name: 'Grind time' })).toHaveValue('16.4')
  await expect(page.getByRole('textbox', { name: 'It weighed' })).toBeFocused()
  await page.getByRole('textbox', { name: 'It weighed' }).fill('17.4')
  await expect(page.getByText('Grind 0.6 s more')).toBeVisible()
  await page.getByRole('textbox', { name: 'Coffee out' }).fill('36')
  await page.getByRole('textbox', { name: 'Brew time' }).fill('17')
  await expect(page.getByRole('img', { name: '36 g in 17 s. That is fast. Aim for 25 to 30 s.' })).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Save shot' }).click()
  await expect(page.getByText('Shot saved')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Too fast' })).toBeVisible()
  await expect(page.getByText('Next time, go finer: 12')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Make one at 12' })).toBeVisible()

  await nav(page, 'Today')
  await expect(page.getByRole('heading', { name: 'Go finer' })).toBeVisible()
  await page.getByRole('link', { name: 'Make one at 12' }).click()
  await page.getByRole('link', { name: 'Already made it?' }).click()
  await expect(page.getByRole('textbox', { name: 'Grind time' })).toHaveValue('17')
  await page.goto('/?bag=bean-start-2')
  await expect(page.getByRole('heading', { name: 'Start at 8' })).toBeVisible()
})

test('making a coffee step by step: top up the dose, time the shot, weigh the cup, get a verdict', async ({ page, request }, info) => {
  const name = user('brew', info.project.name)
  const put = (path: string, data: object) => request.put(`${API}/${path}`, { ...as(name), data: { data, opId: `opid-${path.replace(/\W/g, '-')}` } })
  const roastDate = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10)
  await put('beans/bean-brew-1', { name: 'Night Shift', roaster: 'Corner Roastery', roastDate, roastLevel: 'medium' })
  await put('setups/setup-brew', { machine: 'Sage Bambino Plus', grinder: 'Sage Smart Grinder Pro', grindKind: 'number', finer: 'lower' })
  await signIn(page, name)
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()
  await page.clock.install()
  await nav(page, 'Make coffee')

  await expect(page.getByText('Step 1 of 3')).toBeVisible()
  const grind = page.getByRole('textbox', { name: 'Grind', exact: true })
  await expect(grind).toHaveValue('12')
  await grind.fill('')
  await page.getByRole('button', { name: 'Next: brew it' }).click()
  await expect(page.getByRole('alert')).toContainText('Enter the setting on your grinder’s dial')
  await grind.fill('12')
  await page.getByRole('textbox', { name: 'It weighed' }).fill('11')
  await expect(page.getByText('Grind 6.4 s more')).toBeVisible()
  await page.getByRole('button', { name: 'Next: brew it' }).click()

  // A double tap on Start doesn't stop it, and a reload keeps the time.
  await expect(page.getByRole('heading', { name: 'Brew it' })).toBeFocused()
  await expect(page.getByText('Stop at 36 g')).toBeVisible()
  await page.getByRole('button', { name: 'Start' }).dblclick()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await page.clock.runFor(10_000)
  await expect(page.getByRole('timer')).toHaveText('10')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await page.clock.runFor(18_000)
  await page.getByRole('button', { name: 'Stop' }).click()

  await expect(page.getByRole('heading', { name: 'Weigh the cup' })).toBeVisible()
  const time = page.getByRole('textbox', { name: 'Brew time' })
  expect(Number(await time.inputValue())).toBeGreaterThanOrEqual(28)
  expect(Number(await time.inputValue())).toBeLessThanOrEqual(31)
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('button', { name: 'Next: weigh the cup' }).click()
  await page.getByRole('button', { name: 'Save shot' }).click()
  await expect(page.getByRole('alert')).toContainText('Weigh the cup and enter grams')
  await page.getByRole('textbox', { name: 'Coffee out' }).fill('36')
  await page.getByRole('button', { name: 'Save shot' }).click()
  await expect(page.getByRole('heading', { name: 'Good shot' })).toBeVisible()
  await page.clock.runFor(1000)
  await expect
    .poll(async () => (await (await request.get(`${API}/shots`, as(name))).json()).shots)
    .toMatchObject([{ grind: '12', grindS: 16.4, doseG: 18, yieldG: 36, plan: { yieldG: 36 } }])

  await nav(page, 'Make coffee')
  await expect(page.getByText('Step 1 of 3')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Grind time' })).toHaveValue('16.4')
})

test('a device with no space left says so, and saves once there is room', async ({ page, request }, info) => {
  const name = user('full', info.project.name)
  const put = (path: string, data: object) => request.put(`${API}/${path}`, { ...as(name), data: { data, opId: `opid-${path.replace(/\W/g, '-')}` } })
  await put('beans/bean-full-1', { name: 'Night Shift', roaster: 'Corner Roastery', roastDate: '2026-11-20' })
  await put('setups/setup-full', { machine: 'Gaggia Classic', grinder: 'Niche Zero', grindKind: 'number', finer: 'lower' })
  await signIn(page, name)
  await expect(page.getByRole('link', { name: 'Synced' })).toBeVisible()
  await nav(page, 'Make coffee')
  await page.getByRole('button', { name: 'Next: brew it' }).click()
  await page.getByRole('button', { name: 'Type the time' }).click()
  await page.getByRole('textbox', { name: 'Coffee out' }).fill('36')
  await page.getByRole('textbox', { name: 'Brew time' }).fill('28')
  // This is what a full phone does.
  await page.evaluate(() => {
    const { put, add } = IDBObjectStore.prototype
    const full = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    }
    Object.assign(IDBObjectStore.prototype, { put: full, add: full })
    Object.assign(window, { makeRoom: () => Object.assign(IDBObjectStore.prototype, { put, add }) })
  })
  await page.getByRole('button', { name: 'Save shot' }).click()
  await expect(page.getByRole('alert')).toContainText('this device is out of space')
  await page.evaluate(() => (window as unknown as { makeRoom: () => void }).makeRoom())
  await page.getByRole('button', { name: 'Save shot' }).click()
  await expect(page.getByRole('heading', { name: 'Good shot' })).toBeVisible()
})

test('a coffee from the shop list shows its photo, and still does with no signal', async ({ page }, info) => {
  const photo = `data:image/webp;base64,${readFileSync('apps/web/public/gear/niche-zero.webp').toString('base64')}`
  await page.route('**/api/coffees', (r) => r.fulfill({ json: { list: [{ name: 'Test Blend', roaster: 'Corner Roastery' }], photos: { 'corner-roastery-test-blend': photo } } }))
  await signIn(page, user('shops', info.project.name))
  await page.getByRole('link', { name: 'Add beans' }).click()
  const showsPhoto = async () => {
    await page.getByLabel('Search coffees, or type yours').fill('Corner')
    const img = page.getByRole('button', { name: /Test Blend/ }).locator('img')
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  }
  await showsPhoto()
  await page.unroute('**/api/coffees')
  await page.route('**/api/**', (r) => r.abort())
  await page.reload()
  await showsPhoto()
})

test('the AI chats back and forth, and remembers what was said', async ({ page, request }, info) => {
  const name = user('chat', info.project.name)
  await request.put(`${API}/beans/bean-chat-1`, {
    ...as(name),
    data: { data: { name: 'Test Blend', roaster: 'Corner Roastery', roastDate: '2026-12-01' }, opId: 'opid-chat-bean' },
  })
  await request.put(`${API}/setups/setup-chat-1`, {
    ...as(name),
    data: { data: { machine: 'Gaggia Classic', grinder: 'Niche Zero', grindKind: 'number', finer: 'lower' }, opId: 'opid-chat-setup' },
  })
  const shot = { brewedAt: '2026-12-09T08:00:00.000Z', beanId: 'bean-chat-1', setupId: 'setup-chat-1', grind: '14', doseG: 18, yieldG: 36, seconds: 27 }
  await request.put(`${API}/shots/shot-chat-1`, { ...as(name), data: { data: shot, opId: 'opid-chat-shot' } })
  const sent: { question: string; history: { from: string; text: string }[] }[] = []
  await page.route('**/api/assistant', (r) => {
    sent.push(r.request().postDataJSON())
    return r.fulfill({ json: { aiStatus: 'ok', reply: sent.length === 1 ? 'Hi! How did your last coffee taste?' : 'Good to know.', shotIds: [] } })
  })
  await signIn(page, name)
  const ai = page.getByRole('region', { name: 'Ask the AI' })
  const say = async (text: string) => {
    await ai.getByLabel('Your message').fill(text)
    await ai.getByRole('button', { name: 'Send' }).click()
  }
  await say('hi')
  await expect(ai.getByText('How did your last coffee taste?')).toBeVisible()
  await expect(ai.getByText('Keep the same:')).toHaveCount(0)
  await say('a bit sour')
  await expect(ai.getByText('Good to know.')).toBeInViewport()
  expect(sent[1]).toMatchObject({
    question: 'a bit sour',
    history: [
      { from: 'you', text: 'hi' },
      { from: 'ai', text: 'Hi! How did your last coffee taste?' },
    ],
  })

  await page.reload()
  await expect(ai.getByText('Good to know.')).toBeVisible()
  await ai.getByRole('button', { name: 'New chat' }).click()
  await expect(ai.getByText('Good to know.')).toHaveCount(0)
  await page.unroute('**/api/assistant')
  await page.route('**/api/assistant', (r) => r.abort())
  await say('hi')
  await expect(ai.getByText('The AI didn’t answer just now')).toBeVisible()
  await expect(ai.getByText('Keep the same:')).toHaveCount(0)
})
