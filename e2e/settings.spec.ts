import { expect, test } from '@playwright/test'
import { openHands, closeHand, pointAt } from './browseFixture.ts'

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

  const hands = page.getByRole('dialog', { name: 'Write with hands' })
  await hands.getByRole('button', { name: 'Settings' }).click()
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
  // Escape closes the panel without leaving the camera mode.
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Browsing paragraphs')).toBeVisible()

  // Focusing a paragraph asks for versions with the chosen settings.
  await pointAt(page, page.locator('[data-unit="paragraph"]').filter({ hasText: 'One two three' }))
  await closeHand(page)
  await expect.poll(() => bodies.length).toBeGreaterThan(0)
  expect(bodies[0]!.settings).toEqual({ cli: 'codex', model: 'gpt-6-luna', effort: 'high', fast: true })

  // Saved in this browser: a reload opens the camera mode with the saved script and settings.
  await page.reload()
  await hands.getByRole('button', { name: 'Settings' }).click()
  await expect(panel.getByLabel('Model')).toHaveValue('gpt-6-luna')
  await panel.getByRole('button', { name: 'Done' }).click()
  await expect(panel).toHaveCount(0)
})
