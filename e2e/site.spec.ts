import { expect, test } from '@playwright/test'

test('the website’s sentence changes, and the prompt copies as text an agent can follow', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/site/index.html')
  await page.getByRole('button', { name: 'nearly', exact: true }).click()
  await expect(page.locator('.line')).toHaveText('The ads made the old phone look nearly broken.')
  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe([
    'Install Gestiq on this computer. It’s an open source text editor I control with my hands.', '',
    '1. Check that Git and Node.js 24 or later are installed. If one is missing, stop and tell me how to install it.',
    '2. Clone `https://github.com/diegohmac/gestiq` into a folder called `gestiq` in my home folder. If it’s already there, update it and keep my changes.',
    '3. In that folder, run `node gestiq.mjs install --cli claude`. If you are Codex, use `--cli codex`.',
    '4. Tell me what it printed.', '',
    'It downloads the hand tracking files and adds an icon to my desktop, so ask for my approval if you need it. Leave my sign in and settings as they are.',
  ].join('\n'))
})
