import { expect, test } from '@playwright/test'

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
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByLabel('Script').fill('One two three four five six seven eight nine ten.\n\nEleven twelve.')
  await page.getByLabel('Goal').fill('30')
  await page.getByRole('button', { name: 'Start editing' }).click()

  await page.getByRole('button', { name: 'Settings' }).click()
  const panel = page.getByRole('dialog', { name: 'Model settings' })
  await expect(panel.getByRole('radio', { name: 'Claude CLI' })).toHaveAttribute('aria-checked', 'true')
  await expect(panel.getByLabel('Model')).toHaveValue('claude-haiku-5-5')
  await expect(panel.getByRole('radio', { name: 'Low', exact: true })).toHaveAttribute('aria-checked', 'true')
  // Claude's Fast is greyed out: Haiku has none, and this account has it off.
  await expect(panel.getByRole('radio', { name: 'Fast' })).toBeDisabled()
  await panel.getByLabel('Model').selectOption('claude-opus-5-5')
  await expect(panel.getByRole('radio', { name: 'Fast' })).toBeDisabled()
  expect(fastChecks).toBe(1)
  await page.screenshot({ path: 'test-results/shots/settings-claude.png' })

  await panel.getByRole('radio', { name: 'Codex CLI' }).click()
  await expect(panel.getByLabel('Model')).toHaveValue('gpt-6.2-sol')
  await panel.getByLabel('Model').selectOption('gpt-6-luna')
  await panel.getByRole('radio', { name: 'High', exact: true }).click()
  await panel.getByRole('radio', { name: 'Fast' }).click()
  await page.screenshot({ path: 'test-results/shots/settings-codex.png' })
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)

  await page.locator('[data-pid]').first().hover()
  await page.getByRole('button', { name: 'Shorten' }).click()
  await expect(page.getByText('3 shorter versions')).toBeVisible()
  expect(bodies[0]!.settings).toEqual({ cli: 'codex', model: 'gpt-6-luna', effort: 'high', fast: true })

  // Saved in this browser.
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(panel.getByLabel('Model')).toHaveValue('gpt-6-luna')
  await panel.getByRole('button', { name: 'Done' }).click()
  await expect(panel).toHaveCount(0)

  // Hands mode has the same panel, and Escape closes it without leaving the mode.
  await page.getByRole('button', { name: 'Write with hands' }).click()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByRole('dialog', { name: 'Write with hands' }).getByRole('button', { name: 'Settings' }).click()
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Browsing words')).toBeVisible()
})
