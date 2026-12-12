import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test('switching modes restores the original example for each kind of edit', async ({ page }) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const sample = page.locator('.sample:visible')
  await expect(button('drifted')).toHaveAttribute('aria-pressed', 'true')
  await button('bobbed').click()
  await expect(sample).toHaveText('A paper boat bobbed down the river.')
  await expect(button('drifted')).toHaveAttribute('aria-pressed', 'false')
  await expect(button('bobbed')).toHaveAttribute('aria-pressed', 'true')

  await button('Sentence').press('Enter')
  await expect(button('Sentence')).toHaveAttribute('aria-pressed', 'true')
  await button('Warm').press('Space')
  await expect(sample).toHaveText('Our little paper boat drifted happily down the river.')
  await button('Paragraph').click()
  await button('Shorter').click()
  await expect(sample).toHaveText('We watched our paper boat drift out of sight.')

  await button('Word').click()
  await expect(sample.locator('mark')).toHaveText('drifted')
  await button('Sentence').click()
  await expect(sample).toHaveText('A paper boat drifted down the river.')
  await button('Paragraph').click()
  await expect(button('Original')).toHaveAttribute('aria-pressed', 'true')
  await expect(sample).toHaveText('A paper boat drifted down the river. We watched until it disappeared around the bend.')
})

test('navigation reaches the demo, questions and both installers', async ({ page }) => {
  await page.goto('/')
  await page.screenshot({ path: 'test-results/shots/site.png', fullPage: true })
  for (const [name, id] of [['Try it', 'demo'], ['Questions', 'questions']]) {
    await page.getByRole('link', { name, exact: true }).click()
    await expect(page.locator(`#${id} h2`)).toBeInViewport()
  }
  for (const section of ['footer', 'header']) {
    await page.locator(section).getByRole('link', { name: 'Download', exact: true }).click()
    await expect(page.locator('#download')).toBeInViewport()
  }
  const config = readFileSync(new URL('../../desktop/electron-builder.yml', import.meta.url), 'utf8')
  const { repo } = JSON.parse(readFileSync(new URL('../../../distribution.json', import.meta.url), 'utf8')) as { repo: string | null }
  const installers = repo ? `https://github.com/${repo}/releases/latest/download/` : './download/'
  for (const [system, ending] of [['Mac', 'dmg'], ['Windows', 'exe']]) {
    await expect(page.getByRole('link', { name: `Download for ${system}` })).toHaveAttribute('href', `${installers}Pinchword-${system}.${ending}`)
    expect(config).toContain(`artifactName: Pinchword-${system}.\${ext}`)
  }
})

test('phone layout keeps both installers together and fits the longest example', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const installers = page.locator('#download a')
  await expect(installers).toHaveCount(2)
  const tops = await installers.evaluateAll(links => links.map(link => link.getBoundingClientRect().top))
  expect(tops[0]).toBe(tops[1])
  await page.screenshot({ path: 'test-results/shots/phone.png', fullPage: true })
  await page.getByRole('button', { name: 'Paragraph' }).click()
  await page.getByRole('button', { name: 'Longer' }).click()
  await expect(page.locator('.sample:visible')).toContainText('turning slowly in the current')
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
