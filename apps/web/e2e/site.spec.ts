import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test('the website’s sentence changes, and its buttons download the files the installers are built as', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'nearly', exact: true }).click()
  await expect(page.locator('.line')).toHaveText('The ads made the old phone look nearly broken.')
  const config = readFileSync(new URL('../../desktop/electron-builder.yml', import.meta.url), 'utf8')
  for (const [system, ending] of [['Mac', 'dmg'], ['Windows', 'exe']]) {
    await expect(page.getByRole('link', { name: `Download for ${system}` })).toHaveAttribute('href', `./download/Gestiq-${system}.${ending}`)
    expect(config).toContain(`artifactName: Gestiq-${system}.\${ext}`)
  }
  await page.screenshot({ path: 'test-results/shots/site.png', fullPage: true })
})
