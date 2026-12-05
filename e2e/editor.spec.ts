import { expect, test, type Page, type Route } from '@playwright/test'

const SCRIPT = [
  "I posted every single day for a year. My views went up. My ideas got worse. And by month eight I couldn't tell you what my channel was even about anymore.",
  "So here's what I changed. I stopped asking what I could post today and started asking what I actually wanted to say this month. That one question cut my output in half, and honestly it was the scariest thing I've done since I started this channel.",
  'Three things happened. My videos got longer to make but shorter to watch. My comments turned into real conversations instead of fire emojis. And for the first time in a long time, I was excited to hit record.',
  "If you're burning out on daily posting, try one month of posting less. Tell me how it goes in the comments, and follow if you want to see what month two looks like.",
].join('\n\n')

const SHORTER = [
  "So here's what I changed. I stopped asking what I could post today and asked what I wanted to say this month. That one question cut my output in half, and it scared me.",
  'So I changed one question. Not what can I post today, but what do I want to say this month. It cut my output in half, and it scared me.',
  'I swapped one question: not what can I post today, but what do I want to say this month. It halved my output.',
]

async function start(page: Page) {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByLabel('Script').fill(SCRIPT)
  await page.getByLabel('Goal').fill('45')
  await page.getByRole('button', { name: 'Start editing' }).click()
}

/** Holds /api/variants replies until release() is called, and counts requests. */
function stubVariants(page: Page, texts = SHORTER) {
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => (release = r))
  const state = { count: 0, release: () => release(), bodies: [] as unknown[] }
  void page.route('**/api/variants', async (route: Route) => {
    state.count++
    state.bodies.push(route.request().postDataJSON())
    await gate
    await route.fulfill({ json: { variants: texts.map((text, i) => ({ stop: i + 1, text })) } }).catch(() => {})
  })
  return state
}

const paragraph = (page: Page, i: number) => page.locator('[data-pid]').nth(i)

test('start screen states where the script goes', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Paste your script' })).toBeVisible()
  await expect(page.getByText('Claude CLI on this computer')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start editing' })).toBeDisabled()
  await page.screenshot({ path: 'test-results/shots/0-start.png' })
})

test('shorten, preview, keep and undo as one edit', async ({ page }) => {
  const api = stubVariants(page)
  await start(page)
  await expect(page.getByTestId('status')).toContainText('over your 0:45 goal')
  const before = await page.getByTestId('total').textContent()
  await page.screenshot({ path: 'test-results/shots/1-editor.png' })

  await paragraph(page, 1).hover()
  await page.getByRole('button', { name: 'Shorten' }).click()
  await expect(page.getByText('Writing shorter versions')).toBeVisible()
  // The control moves before versions arrive.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: /Keep/ })).toBeDisabled()
  api.release()
  await expect(page.getByTestId('editing-text')).toHaveText(SHORTER[1]!)
  await expect(page.getByText('with this version')).toBeVisible()
  await expect(page.getByText('3 shorter versions')).toBeVisible()
  await expect(page.getByText('Close one hand to keep')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  expect(api.count).toBe(1)
  const body = api.bodies[0] as { script: string; paragraph: string; direction: string; targets: { words: number }[] }
  expect(body.script).toContain('If you\'re burning out')
  expect(body.direction).toBe('shorter')
  expect(body.targets).toHaveLength(3)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/shots/2-preview.png' })

  await page.keyboard.press('Enter')
  await expect(page.getByText(/Paragraph shortened by \d+ s/)).toBeVisible()
  await expect(paragraph(page, 1).locator('textarea')).toHaveValue(SHORTER[1]!)
  expect(await page.getByTestId('total').textContent()).not.toBe(before)
  await page.screenshot({ path: 'test-results/shots/3-kept.png' })

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(paragraph(page, 1).locator('textarea')).toHaveValue(SCRIPT.split('\n\n')[1]!)
  expect(await page.getByTestId('total').textContent()).toBe(before)
})

test('typing while versions load drops them and keeps the typing', async ({ page }) => {
  const api = stubVariants(page)
  await start(page)
  await paragraph(page, 1).hover()
  await page.getByRole('button', { name: 'Shorten' }).click()
  await expect(page.getByText('Writing shorter versions')).toBeVisible()
  const other = paragraph(page, 3).locator('textarea')
  await other.click()
  await other.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length))
  await other.type(' Bye!')
  await expect(page.getByText('You edited the script, so these versions no longer fit.')).toBeVisible()
  api.release()
  await page.waitForTimeout(200)
  await expect(page.getByText('You edited the script, so these versions no longer fit.')).toBeVisible()
  await expect(other).toHaveValue(/Bye!$/)
  await expect(page.getByTestId('editing-text')).toHaveText(SCRIPT.split('\n\n')[1]!)
  await page.screenshot({ path: 'test-results/shots/4-stale.png' })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('length-control')).toHaveCount(0)
})

test('Enter on a focused Cancel button cancels instead of keeping', async ({ page }) => {
  const api = stubVariants(page)
  await start(page)
  await paragraph(page, 1).hover()
  await page.getByRole('button', { name: 'Shorten' }).click()
  api.release()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('editing-text')).toHaveText(SHORTER[0]!)
  await page.getByRole('button', { name: /Cancel/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('length-control')).toHaveCount(0)
  await expect(paragraph(page, 1).locator('textarea')).toHaveValue(SCRIPT.split('\n\n')[1]!)
})

test('turning the camera off while it starts stops the camera', async ({ page }) => {
  await page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = []
    ;(window as unknown as { __tracks: MediaStreamTrack[] }).__tracks = tracks
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await orig(c)
      tracks.push(...s.getTracks())
      return s
    }
  })
  await start(page)
  await page.getByRole('button', { name: 'Use camera' }).click()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.waitForFunction(() => (window as unknown as { __tracks: unknown[] }).__tracks.length > 0)
  await page.getByRole('button', { name: 'Camera on' }).click()
  await page.waitForTimeout(1500)
  const live = await page.evaluate(() =>
    (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.filter((t) => t.readyState === 'live').length,
  )
  expect(live).toBe(0)
  await expect(page.getByRole('button', { name: 'Use camera' })).toBeVisible()
})

test('a failed request leaves the text alone', async ({ page }) => {
  await page.route('**/api/variants', (route) => route.fulfill({ status: 502, json: { error: 'claude exited with code 1' } }))
  await start(page)
  await paragraph(page, 2).hover()
  await page.getByRole('button', { name: 'Lengthen' }).click()
  await expect(page.getByText("Couldn't get versions.")).toBeVisible()
  await expect(page.getByRole('button', { name: /Keep/ })).toBeDisabled()
  await page.screenshot({ path: 'test-results/shots/5-failed.png' })
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(paragraph(page, 2).locator('textarea')).toHaveValue(SCRIPT.split('\n\n')[2]!)
})

test('the draft survives a reload', async ({ page }) => {
  await start(page)
  await paragraph(page, 0).locator('textarea').fill('Edited hook line.')
  await page.reload()
  await expect(paragraph(page, 0).locator('textarea')).toHaveValue('Edited hook line.')
  await expect(page.getByTestId('status')).toContainText('0:45 goal')
})

test('timed read refuses a read that is too short', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Time my read' }).click()
  await expect(page.getByText('Read the script out loud at your normal pace.')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/6-timing.png' })
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByText('That read was too short to measure. Try again.')).toBeVisible()
})

test('camera explains itself first, runs locally, and only talks to this computer', async ({ page }) => {
  const hosts = new Set<string>()
  page.on('request', (r) => hosts.add(new URL(r.url()).host))
  await start(page)
  await page.getByRole('button', { name: 'Use camera' }).click()
  await expect(page.getByText('Edit with your hands')).toBeVisible()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByText('Video stays on this device')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Camera on' })).toBeVisible()
  // The fake camera shows no hands, so the hint appears after a few seconds.
  await expect(page.getByText('Can’t see your hands.')).toBeVisible({ timeout: 15_000 })
  await page.screenshot({ path: 'test-results/shots/7-camera.png' })

  // With the camera on, the edit says how to rest, keep and cancel with your hands.
  const api = stubVariants(page)
  await paragraph(page, 1).hover()
  await page.getByRole('button', { name: 'Shorten' }).click()
  await expect(page.getByText('Writing shorter versions. You can lower your hands while they load.')).toBeVisible()
  api.release()
  await expect(page.getByText('✊ Close one hand to keep. ✋ Hold up an open hand to cancel.')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/8-camera-keep.png' })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Camera on' }).click()
  await expect(page.getByText('Video stays on this device')).toHaveCount(0)
  expect([...hosts].filter((h) => h !== new URL(page.url()).host)).toEqual([])
})
