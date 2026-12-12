import { expect, test } from '@playwright/test'
import { INSTALL_PAGES } from '../src/lib/engines.ts'
import { installPageFrom, openHands, pinch, pointAt, sendPoint, thumbsDown } from './browseFixture.ts'

test('settings pick the CLI, model, reasoning and speed, and every request carries them', async ({ page }) => {
  let fastChecks = 0
  await page.route('**/api/claude-fast', (r) => {
    fastChecks++
    return r.fulfill({ json: { available: false } })
  })
  const bodies: Record<string, unknown>[] = []
  await page.route('**/api/variants', (r) => {
    bodies.push(r.request().postDataJSON())
    return r.fulfill({ json: { variants: ['a b', 'a', 'b'].map((text, i) => ({ stop: i + 1, text })) } })
  })
  await openHands(page, 'One two three four five six seven eight nine ten.\n\nEleven twelve.')

  const hands = page.getByRole('main')
  await hands.getByRole('button', { name: 'Settings' }).click()
  const panel = page.getByRole('dialog', { name: 'Model settings' })
  await expect(panel.getByRole('radio', { name: 'Claude Code' })).toHaveAttribute('aria-checked', 'true')
  const model = (name: string) => panel.getByRole('radiogroup', { name: 'Model', exact: true }).getByRole('radio', { name, exact: true })
  await expect(model('Haiku 5.5')).toHaveAttribute('aria-checked', 'true')
  await expect(panel.getByRole('radio', { name: 'Low', exact: true })).toHaveAttribute('aria-checked', 'true')
  // Claude's Fast is greyed out: Haiku has none, and this account has it off.
  await expect(panel.getByRole('radio', { name: 'Fast' })).toBeDisabled()
  await model('Opus 5.5').click()
  await expect(panel.getByRole('radio', { name: 'Fast' })).toBeDisabled()
  expect(fastChecks).toBe(1)
  await page.screenshot({ path: 'test-results/shots/settings-claude.png' })

  await panel.getByRole('radio', { name: 'Codex' }).click()
  await expect(model('GPT 6.2 Sol')).toHaveAttribute('aria-checked', 'true')
  await model('GPT 6 Luna').click()
  await panel.getByRole('radio', { name: 'High', exact: true }).click()
  await panel.getByRole('radio', { name: 'Fast' }).click()
  await page.screenshot({ path: 'test-results/shots/settings-codex.png' })
  // Escape closes the panel and nothing else.
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Browsing paragraphs')).toBeVisible()

  // Focusing a paragraph asks for versions with the chosen settings.
  await pointAt(page, page.locator('[data-unit="paragraph"]').filter({ hasText: 'One two three' }))
  await pinch(page)
  await expect.poll(() => bodies.length).toBeGreaterThan(0)
  expect(bodies[0]!.settings).toEqual({ cli: 'codex', model: 'gpt-6-luna', effort: 'high', fast: true })

  // Saved on this computer: a reload opens the camera mode with the saved script and settings.
  await page.reload()
  await hands.getByRole('button', { name: 'Settings' }).click()
  await expect(model('GPT 6 Luna')).toHaveAttribute('aria-checked', 'true')
  await panel.getByRole('button', { name: 'Done' }).click()
  await expect(panel).toHaveCount(0)
})

test('a request made before it’s known which CLI is installed leaves the choice to the app', async ({ page }) => {
  let found = () => {}
  const looking = new Promise<void>((resolve) => (found = resolve))
  await page.route('**/api/settings', async (r) => {
    await looking
    await r.fulfill({ json: { defaults: { cli: 'codex', model: 'gpt-6.2-sol', effort: 'low', fast: false } } })
  })
  const bodies: { settings?: { cli: string } }[] = []
  await page.route('**/api/variants', (r) => {
    bodies.push(r.request().postDataJSON())
    return r.fulfill({ json: { variants: ['a b', 'a', 'b'].map((text, i) => ({ stop: i + 1, text })) } })
  })
  await openHands(page, 'One two three four five six seven eight nine ten.')
  const ask = async () => {
    const before = bodies.length
    await pointAt(page, page.locator('[data-unit="paragraph"]').first())
    await pinch(page)
    await expect.poll(() => bodies.length).toBe(before + 2)
    await page.keyboard.press('Escape')
    return bodies.slice(before).map((b) => b.settings?.cli)
  }
  expect(await ask()).toEqual([undefined, undefined])
  found()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('radio', { name: 'Codex' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Done' }).click()
  expect(await ask()).toEqual(['codex', 'codex'])
})

test('the hand can use everything in the top bar and Settings', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(new URL(request.url()).pathname))
  await page.route('**/api/claude-fast', r => r.fulfill({ json: { available: false } }))
  await openHands(page, 'One two three four five six seven eight nine ten.\n\nEleven twelve.')
  const press = async (button: ReturnType<typeof page.getByRole>) => {
    await pointAt(page, button)
    await expect(button).toHaveAttribute('data-picked', '')
    await pinch(page)
  }

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await press(page.getByRole('button', { name: 'Copy text' }))
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Eleven twelve.')

  await press(page.getByRole('button', { name: 'Settings' }))
  const panel = page.getByRole('dialog', { name: 'Model settings' })
  await expect(panel).toBeVisible()
  await expect(page.locator('.hm-legend > div > span')).toHaveText(['Point', 'Pinch to choose', 'Thumbs down to close'])
  const radio = (name: string) => panel.getByRole('radio', { name, exact: true })
  for (const name of ['Sonnet 5.5', 'Medium', 'Codex', 'GPT 6 Luna', 'Fast']) {
    await press(radio(name))
    await expect(radio(name)).toHaveAttribute('aria-checked', 'true')
  }
  // The ring stays on top of the panel.
  const order = (selector: string) => page.locator(selector).evaluate(el => Number(getComputedStyle(el).zIndex))
  expect(await order('.hm-pointer')).toBeGreaterThan(await order('.settings-panel'))
  await page.screenshot({ path: 'test-results/shots/settings-hand.png' })

  // Away from its buttons a pinch does nothing, and the text behind can't open.
  await pointAt(page, page.locator('[data-unit="paragraph"]').filter({ hasText: 'One two three' }))
  await pinch(page)
  await expect(panel).toBeVisible()
  await press(panel.getByRole('button', { name: 'Done' }))
  await expect(panel).toHaveCount(0)

  await press(page.getByRole('button', { name: 'Settings' }))
  await expect(panel).toBeVisible()
  await thumbsDown(page)
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Browsing paragraphs')).toBeVisible()
  expect(requests).not.toContain('/api/variants')
})

test('a fist at the bottom of Settings scrolls it when it is taller than the window, and buttons out of view stay out of reach', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 })
  await openHands(page, 'One two three.')
  await page.getByRole('button', { name: 'Settings' }).click()
  const panel = page.getByRole('dialog', { name: 'Model settings' })
  const done = panel.getByRole('button', { name: 'Done' })
  await expect(done).not.toBeInViewport()
  const box = (await done.boundingBox())!
  await sendPoint(page, { x: box.x + box.width / 2, y: Math.min(box.y, 415) })
  await expect(done).not.toHaveAttribute('data-picked')
  const edge = (await panel.boundingBox())!
  await sendPoint(page, { x: edge.x + edge.width / 2, y: edge.y + edge.height - 6, fist: true })
  await expect(panel).toHaveAttribute('data-edge', 'down')
  await expect(done).toBeInViewport({ ratio: 1 })
  // At the end it stops, and what's in the edge can be pressed again.
  await expect(panel).not.toHaveAttribute('data-edge')
  await sendPoint(page, { x: box.x + box.width / 2, y: (await done.boundingBox())!.y + 4 })
  await expect(done).toHaveAttribute('data-picked', '')
})

test('without either CLI a card points to their install guides first, and goes once one is found', async ({ page }) => {
  let installed = { claude: false, codex: false }
  await page.route('**/api/settings', (r) => r.fulfill({ json: { installed } }))
  await page.goto('/')
  const card = page.getByRole('region', { name: 'Install Claude Code or Codex' })
  await expect(card).toContainText('Neither is on this computer yet.')
  // Hands can't open anything without a CLI, so the camera card waits.
  await expect(page.getByText('Edit with your hands')).toHaveCount(0)
  expect(await installPageFrom(page, () => card.getByRole('button', { name: 'Get Claude Code' }).click())).toBe(INSTALL_PAGES.claude)
  expect(await installPageFrom(page, () => card.getByRole('button', { name: 'Get Codex' }).click())).toBe(INSTALL_PAGES.codex)

  installed = { claude: true, codex: false }
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(card).toHaveCount(0)
  await expect(page.getByText('Edit with your hands')).toBeVisible()

  // Settings says when the picked CLI is the missing one.
  await page.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const panel = page.getByRole('dialog', { name: 'Model settings' })
  await expect(panel).not.toContainText('isn’t installed')
  await panel.getByRole('radio', { name: 'Codex' }).click()
  await expect(panel).toContainText('Codex isn’t installed on this computer.')
  expect(await installPageFrom(page, () => panel.getByRole('button', { name: 'Get Codex' }).click())).toBe(INSTALL_PAGES.codex)
})

test('Not now puts the install card away for this visit and shows the camera card', async ({ page }) => {
  await page.route('**/api/settings', (r) => r.fulfill({ json: { installed: { claude: false, codex: false } } }))
  await page.goto('/')
  await page.getByRole('region', { name: 'Install Claude Code or Codex' }).getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('region', { name: 'Install Claude Code or Codex' })).toHaveCount(0)
  await expect(page.getByText('Edit with your hands')).toBeVisible()
})
