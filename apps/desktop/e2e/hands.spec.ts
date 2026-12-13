import { expect, test, type Page, type Route } from '@playwright/test'
import { knuckles, POINTER_LOSS_MS, toScreen } from '../src/hands/pointer.ts'
import { makeHand } from '../src/hands/testHands.ts'
import { holdShape, openHands as openBrowse, pinch, pointAt, sendFrames, sendPoint, turnOptions, thumbsDown, OPTIONS_LEGEND } from './browseFixture.ts'

// The fake camera never shows a hand. Tests feed gestures and landmarks through the dev hooks
// and stub model replies.

const SCRIPT = [
  'I used to replace my phone every single year, and honestly I thought that was completely normal. Everyone I knew was doing it, the ads made the old one look basically broken, and I really liked having the newest thing in my pocket.',
  "Then last year I actually sat down and added it all up, and it came to almost four thousand dollars over five years. That's a trip to Japan.",
  "So here's what I do now. If you try it, tell me in the comments how much you saved.",
].join('\n\n')

/** Holds replies on `pattern` until release(), and records request bodies. */
function stub(page: Page, pattern: string, reply: (body: Record<string, unknown>) => unknown) {
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => (release = r))
  const state = { bodies: [] as Record<string, unknown>[], release: () => release() }
  void page.route(pattern, async (route: Route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    state.bodies.push(body)
    await gate
    await route.fulfill({ json: reply(body) }).catch(() => {})
  })
  return state
}

const openHands = (page: Page) => openBrowse(page, SCRIPT)

async function browseTo(page: Page, unit: 'word' | 'sentence' | 'paragraph', word: string) {
  const shape = { word: 'one', sentence: 'two', paragraph: 'four' } as const
  await holdShape(page, shape[unit])
  await expect(page.locator('.hm-label')).toHaveText(`Browsing ${unit}s`)
  await pointAt(page, page.locator(`[data-unit="${unit}"]`).filter({ hasText: word }))
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** The text box the writer types in. */
const script = (page: Page) => page.getByLabel('Text')

test('the page opens on an empty editor, and turning on the camera moves the pointer with tracked landmarks', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Pinchword')
  const hands = page.getByRole('main')
  await expect(hands.locator('.hm-brand')).toHaveText('Pinchword')
  await expect(script(page)).toHaveAttribute('placeholder', 'Type or paste your text here')
  await expect(script(page)).toBeFocused()
  await expect(hands.getByText('0 words')).toBeVisible()
  await expect(hands.getByText('Edit with your hands')).toBeVisible()
  await expect(hands.getByText('Your camera turns on so Pinchword can follow your hands. Video never leaves this computer.')).toBeVisible()
  await expect(hands.getByText('When you open a word, sentence or paragraph, your text goes to Claude to write the versions.')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/editor-empty.png' })
  await script(page).fill(SCRIPT)
  await expect(button(page, 'Try an example')).toHaveCount(0)
  await expect(hands.getByText('90 words')).toBeVisible()
  const pointer = hands.locator('.hm-pointer')
  await expect(pointer).toHaveCount(0)
  await expect(hands.locator('.hm-legend')).toHaveCount(0)
  await button(page, 'Turn on camera').click()
  await expect(hands.getByText('Browsing paragraphs')).toBeVisible()
  await expect(hands.locator('.hm-text')).toContainText('I used to replace')
  await expect(hands.getByRole('button')).toHaveText(['', 'Settings', 'Copy text'])
  await expect(button(page, 'Mute gesture sounds')).toBeVisible()
  await expect(pointer).toBeHidden()

  const first = makeHand({ cx: 0.4 })
  const second = makeHand({ cx: 0.65, cy: 0.75 })
  const t = await page.evaluate(() => performance.now())
  await sendFrames(page, [{ t, hands: [first] }])
  await expect(pointer).toBeVisible()
  const center = () => pointer.evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return { x: left + width / 2, y: top + height / 2 }
  })
  const mapped = toScreen(knuckles(first)!)
  const before = await center()
  expect(before.x).toBeCloseTo(mapped.x * 1100, 2)
  expect(before.y).toBeCloseTo(mapped.y * 900, 2)
  await sendFrames(page, [{ t: t + 33, hands: [second] }])
  const after = await center()
  expect(after.x).toBeGreaterThan(before.x)
  expect(after.y).toBeGreaterThan(before.y)
  await sendFrames(page, [{ t: t + 66, hands: [] }, { t: t + 67 + POINTER_LOSS_MS, hands: [] }])
  await expect(pointer).toBeHidden()
})

test('a tracked fist scrolls by the distance the pointer travels, then releases without a pinch', async ({ page }) => {
  await openBrowse(page, Array(6).fill(SCRIPT).join('\n\n'))
  const text = page.locator('.hm-text')
  const pointerY = () => page.locator('.hm-pointer').evaluate(el => {
    const box = el.getBoundingClientRect()
    return Math.round(box.top + box.height / 2)
  })
  let t = await page.evaluate(() => performance.now())
  const move = (shape: 'flat' | 'fist', cy: number) =>
    sendFrames(page, [{ t: t += 33, hands: [makeHand({ shape, cy })] }])
  await move('flat', 0.55)
  await move('fist', 0.55)
  const start = await pointerY()
  await move('fist', 0.6)
  await move('fist', 0.65)
  const travel = (await pointerY()) - start
  expect(travel).toBeGreaterThan(0)
  expect(await text.evaluate(el => el.scrollTop)).toBe(travel)
  await expect(page.locator('.hm-legend .now')).toContainText('Make a fist to scroll')
  await page.screenshot({ path: 'test-results/shots/fist-scroll.png' })
  await move('flat', 0.65)
  await move('flat', 0.55)
  expect(await text.evaluate(el => el.scrollTop)).toBe(travel)
  await expect(page.locator('.hm-legend .now')).toContainText('Paragraphs')
})

// Observe the actual decoded recording and the part Web Audio plays on each gesture.
async function listen(page: Page) {
  await page.addInitScript(() => {
    const sounds: number[] = []
    Object.assign(window, { sounds })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      start.call(this, when, offset, duration)
      if (this.buffer && this.context.state === 'running') sounds.push(Math.round((offset ?? 0) * 1000))
    }
  })
  return () => page.evaluate(() => (window as Window & { sounds?: number[] }).sounds)
}

test('pinch on a word, turn through its alternatives and pinch to keep', async ({ page }) => {
  const sounds = await listen(page)
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of', 'all but', 'totally'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await pinch(page)
  await expect(page.locator('.hm-card')).toHaveText('Finding other words. This takes about 10 seconds.')
  await page.screenshot({ path: 'test-results/shots/hands-2-loading.png' })
  await expect.poll(() => api.bodies[0]).toMatchObject({ word: 'basically', occurrence: 0 })
  expect(String(api.bodies[0]!.sentence)).toMatch(/^Everyone I knew/)
  await expect(page.locator('.hm-legend > div > span')).toHaveText(['Thumbs down to leave'])
  await sendPoint(page, { x: 300, y: 500 })
  await expect(page.locator('.hm-pointer')).toBeVisible()
  api.release()
  await expect(page.locator('.hm-mark')).toHaveText('basically')
  const strip = page.locator('.hm-strip')
  await expect(strip.locator('.hm-option')).toHaveText([
    'practically', 'pretty much', 'nearly', 'kind of', 'all but', 'totally', 'basically',
  ])
  await expect(strip.locator('.orig')).toHaveText('basically')
  const stripBox = (await strip.boundingBox())!
  const wordBox = (await page.locator('.hm-mark').boundingBox())!
  expect(stripBox.y).toBeGreaterThan(wordBox.y + wordBox.height)
  await expect(page.locator('.hm-dim').filter({ hasText: 'Everyone I knew' })).toBeVisible()
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
  const selected = strip.locator('.hm-option[aria-pressed="true"]')
  await turnOptions(page, 'right')
  await expect(selected).toHaveText('basically')
  expect(await sounds()).toEqual([0])
  for (const name of ['totally', 'all but', 'kind of', 'nearly', 'pretty much', 'practically']) {
    await turnOptions(page, 'left')
    await expect(selected).toHaveText(name)
  }
  await turnOptions(page, 'left')
  await expect(selected).toHaveText('practically')
  // The last two options shift the lowest tick down. Turning past either end stays silent.
  expect(await sounds()).toEqual([0, 900, 720, 540, 360, 360, 360])
  await expect(page.locator('.hm-mark')).toHaveText('practically')
  await page.screenshot({ path: 'test-results/shots/hands-3-word.png' })
  await pinch(page)
  await expect(page.getByText('Browsing words')).toBeVisible()
  await expect(script(page)).toHaveValue(/look practically broken/)
  expect((await sounds())?.at(-1)).toBe(180)
})

test('muting by hand survives a reload and switching back on restores gesture sounds', async ({ page }) => {
  const sounds = await listen(page)
  const api = stub(page, '**/api/words', () => ({ alternatives: ['nearly', 'practically'] }))
  api.release()
  await openHands(page)
  await pointAt(page, button(page, 'Mute gesture sounds'))
  await pinch(page)
  await expect(button(page, 'Turn on gesture sounds')).toBeVisible()
  await page.reload()
  await expect(button(page, 'Turn on gesture sounds')).toBeVisible()
  await browseTo(page, 'word', 'basically')
  await pinch(page)
  await expect(button(page, 'nearly')).toBeVisible()
  await turnOptions(page, 'left')
  await pinch(page)
  await expect(script(page)).toHaveValue(/look practically broken/)
  expect(await sounds()).toEqual([])

  await button(page, 'Turn on gesture sounds').click()
  await browseTo(page, 'word', 'practically')
  await pinch(page)
  await button(page, 'nearly').hover()
  await thumbsDown(page)
  expect(await sounds()).toEqual([0])
})

test('a retry, returning to Original and leaving it unchanged are silent', async ({ page }) => {
  const sounds = await listen(page)
  let failed = false
  await page.route('**/api/words', route => {
    if (failed) return route.fulfill({ json: { alternatives: ['nearly', 'practically'] } })
    failed = true
    return route.fulfill({ status: 502, json: { error: 'down' } })
  })
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await pinch(page)
  await button(page, 'Try again').click()
  await expect(button(page, 'nearly')).toBeVisible()
  await turnOptions(page, 'left')
  await turnOptions(page, 'right')
  await pinch(page)
  await expect(script(page)).toHaveValue(SCRIPT)
  expect(await sounds()).toEqual([0, 900])
})

test('pinch on a sentence, turn to a warmer tone and pinch to keep', async ({ page }) => {
  const sounds = await listen(page)
  const api = stub(page, '**/api/tone', () => ({
    tones: [
      { step: -2, text: 'Everyone did it, and the ads framed old phones as broken.' },
      { step: -1, text: 'Everyone did it; the ads made old phones look broken.' },
      { step: 1, text: 'Honestly, everyone I knew did it, and those ads made my old phone feel broken.' },
      { step: 2, text: 'Everyone I loved was doing it, and the ads made my poor old phone feel totally broken.' },
    ],
  }))
  await openHands(page)
  await browseTo(page, 'sentence', 'basically')
  await pinch(page)
  await expect(page.getByText('Writing warmer and colder versions. This takes about 10 seconds.')).toBeVisible()
  api.release()
  await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
  await expect(page.locator('.hm-label')).toHaveText('Sentence tone Original')
  await turnOptions(page, 'right')
  await expect(page.locator('.hm-label')).toHaveText('Sentence tone Warm')
  await expect(page.locator('.hm-strip .hm-option[aria-pressed="true"]')).toHaveText('Warm')
  await expect(page.locator('.hm-read')).toHaveText(SCRIPT.replace(
    /Everyone I knew was doing it, the ads made the old one look basically broken, and I really liked having the newest thing in my pocket\./,
    'Honestly, everyone I knew did it, and those ads made my old phone feel broken.',
  ))
  await page.screenshot({ path: 'test-results/shots/hands-4-tone.png' })
  await pinch(page)
  await expect(script(page)).toHaveValue(/Honestly, everyone I knew did it, and those ads made my old phone feel broken\./)
  expect(await sounds()).toEqual([0, 540, 180])
})

test('pinch on a paragraph, turn to a shorter version and pinch to keep', async ({ page }) => {
  const sounds = await listen(page)
  const api = stub(page, '**/api/variants', (body) => ({
    variants: (body.direction === 'shorter'
      ? ['Last year I added it all up: almost four thousand dollars over five years. A trip to Japan.', 'Last year I added it up: four thousand dollars in five years.', 'Four thousand dollars in five years.']
      : ['a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six', 'a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six seven eight', 'a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six seven eight nine ten']
    ).map((text, i) => ({ stop: i + 1, text })),
  }))
  await openHands(page)
  await browseTo(page, 'paragraph', 'Japan')
  await pinch(page)
  await expect(page.getByText('Writing shorter and longer versions. This takes about 10 seconds.')).toBeVisible()
  api.release()
  await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
  expect(api.bodies.map((b) => b.direction).sort()).toEqual(['longer', 'shorter'])
  const shorter = button(page, 'Shorter 18 words')
  await turnOptions(page, 'left')
  await expect(shorter).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Shorter, 1 of 3')
  await pinch(page)
  await expect(script(page)).toHaveValue(/\n\nLast year I added it all up: almost four thousand dollars over five years\. A trip to Japan\.\n\n/)
  expect(await sounds()).toEqual([0, 720, 180])
})

test('a missing sound device cannot block an edit', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'AudioContext', { value: undefined })
  })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const api = stub(page, '**/api/words', () => ({ alternatives: ['nearly'] }))
  api.release()
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await pinch(page)
  await button(page, 'nearly').click()
  await expect(script(page)).toHaveValue(/look nearly broken/)
  expect(errors).toEqual([])
})

test('finger counts leave options open and Esc discards a preview', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await pinch(page)
  api.release()
  await expect(page.locator('.hm-strip .hm-option')).toHaveCount(5)
  const alternative = button(page, 'kind of')
  await turnOptions(page, 'left')
  await holdShape(page, 'four', alternative)
  await expect(alternative).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.locator('.hm-label')).toHaveText('Browsing words')
  await expect(page.locator('.hm-strip')).toHaveCount(0)
  await expect(page.locator('.hm-glow')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.hm-label')).toHaveText('Browsing words')
  await expect(script(page)).toHaveValue(SCRIPT)
})

test('a pinch while loading does nothing, a thumbs down leaves, and the pending reply cannot reopen options', async ({ page }) => {
  await openHands(page)
  await page.reload()
  // The camera was turned on before, so it starts straight away, on the saved text.
  await expect(page.getByText('Edit with your hands')).toHaveCount(0)
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
  await expect(script(page)).toHaveValue(SCRIPT)
  await browseTo(page, 'word', 'basically')
  const pending = stub(page, '**/api/words', () => ({ alternatives: ['nearly'] }))
  await pinch(page)
  await expect(page.locator('.hm-card')).toHaveText('Finding other words. This takes about 10 seconds.')
  await expect.poll(() => pending.bodies).toHaveLength(1)

  const cancelled = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname === '/api/words')
  await pinch(page)
  await expect(page.locator('.hm-card')).toBeVisible()
  await thumbsDown(page)
  await expect(page.locator('.hm-label')).toHaveText('Browsing words')
  await cancelled
  pending.release()
  await expect(page.locator('.hm-card')).toHaveCount(0)
  await expect(page.locator('.hm-strip')).toHaveCount(0)
  await expect(script(page)).toHaveValue(SCRIPT)
})

test('a kept change lands in the text box', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await pinch(page)
  api.release()
  await expect(page.locator('.hm-option')).toHaveCount(5)
  await turnOptions(page, 'left', 4)
  await pinch(page)
  await expect(page.locator('.hm-text')).toContainText('look practically broken')
  await expect(script(page)).toHaveValue(/look practically broken/)
})

test('on the dev server, R records what the tracker sees and saves it as a file', async ({ page }) => {
  await openHands(page)
  await page.keyboard.press('r')
  await expect(page.getByText('Recording hands. Press R again to save.')).toBeVisible()
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { __handsLog?: unknown[] }).__handsLog?.length ?? 0,
  )).toBeGreaterThan(0)
  const saved = page.waitForEvent('download')
  await page.keyboard.press('r')
  const file = await saved
  expect(file.suggestedFilename()).toMatch(/^hands-.*\.json$/)
  const frames = JSON.parse(await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8')) as unknown[]
  expect(frames.length).toBeGreaterThan(0)
  expect(Object.keys(frames[0] as object).sort()).toEqual(['hands', 't'])
  await expect(page.getByText('Recording hands. Press R again to save.')).toHaveCount(0)
})

test('a side whose versions fail once is asked again, so both shorter and longer show', async ({ page }) => {
  let shorterCalls = 0
  await page.route('**/api/variants', (route) => {
    const body = route.request().postDataJSON() as { direction: string }
    if (body.direction === 'shorter' && ++shorterCalls === 1) return route.fulfill({ status: 502, json: { error: 'too few versions' } })
    const texts = body.direction === 'shorter' ? ['Short one.', 'Shorter.', 'Tiny.'] : ['Long one and more.', 'Longer one and more and more.', 'Longest one and more and more and more.']
    return route.fulfill({ json: { variants: texts.map((text, i) => ({ stop: i + 1, text })) } })
  })
  await openHands(page)
  await browseTo(page, 'paragraph', 'Japan')
  await pinch(page)
  const strip = page.locator('.hm-strip')
  await expect(strip.getByRole('button', { name: /^Shorter/ })).toHaveCount(3)
  await expect(strip.getByRole('button', { name: /^Longer/ })).toHaveCount(3)
  await turnOptions(page, 'left', 3)
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Shorter, 3 of 3')
  expect(shorterCalls).toBe(2)
})

test('when one side still fails after its retry, the screen says which is missing', async ({ page }) => {
  await page.route('**/api/variants', (route) => {
    const body = route.request().postDataJSON() as { direction: string }
    if (body.direction === 'shorter') return route.fulfill({ status: 502, json: { error: 'The reply had fewer than three distinct versions.' } })
    return route.fulfill({ json: { variants: ['Long one and more.', 'Longer one and more and more.', 'Longest one and more and more and more.'].map((text, i) => ({ stop: i + 1, text })) } })
  })
  await openHands(page)
  await browseTo(page, 'paragraph', 'Japan')
  await pinch(page)
  await expect(page.getByText('Couldn’t get shorter versions. Leave and open it again to retry.')).toBeVisible()
  const strip = page.locator('.hm-strip')
  await expect(strip.getByRole('button', { name: /^Shorter/ })).toHaveCount(0)
  await expect(strip.getByRole('button', { name: /^Longer/ })).toHaveCount(3)
  await expect(strip.getByRole('button', { name: /^Original/ })).toHaveAttribute('aria-pressed', 'true')
  await turnOptions(page, 'left')
  await expect(strip.getByRole('button', { name: /^Original/ })).toHaveAttribute('aria-pressed', 'true')
  await turnOptions(page, 'right', 3)
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Longer, 3 of 3')
})

test('Not now leaves the camera off with a button to turn it on later', async ({ page }) => {
  await page.goto('/')
  await script(page).fill(SCRIPT)
  await button(page, 'Not now').click()
  await expect(page.getByText('Edit with your hands')).toHaveCount(0)
  await expect(page.locator('.hm-brand')).toHaveText('Pinchword')
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Turn on camera', '', 'Settings', 'Copy text'])
  await button(page, 'Turn on camera').click()
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['', 'Settings', 'Copy text'])
})

test('Try an example fills an empty page and leaves the cursor in the text', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Try an example').click()
  await expect(script(page)).toHaveValue(/^I bought my first record player[^]+\n\nIt took me[^]+\n\nI still have it\.[^]+ say yes\.$/)
  await expect(script(page)).toBeFocused()
  await expect(button(page, 'Try an example')).toHaveCount(0)
  await script(page).fill('')
  await expect(button(page, 'Try an example')).toBeVisible()
})

test('the corner says what to do until it finds a hand, and the page stays clear', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Turn on camera').click()
  const corner = page.locator('.hm-peek')
  await expect(corner).toContainText('Raise a hand')
  await page.screenshot({ path: 'test-results/shots/corner-raise.png' })
  await expect(corner).toContainText('Can’t find your handTry more light, or step back', { timeout: 20_000 })
  await page.screenshot({ path: 'test-results/shots/corner-missing.png' })
  await sendFrames(page, [{ t: await page.evaluate(() => performance.now()), hands: [makeHand({ cx: 0.5 })] }])
  await expect(corner).toHaveText('')
  await page.screenshot({ path: 'test-results/shots/corner-seen.png' })
  await expect(page.locator('.hm-text')).toHaveText('Try an example')
})

test('a camera problem shows in the corner, and trying again can fix it', async ({ page }) => {
  // Which error the camera fails with, kept over a reload.
  const fail = (name: string) => page.evaluate((name) => sessionStorage.setItem('fail', name), name)
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (want) => {
      const name = sessionStorage.getItem('fail')
      return name ? Promise.reject(new DOMException('', name)) : real(want)
    }
  })
  await page.goto('/')
  await fail('NotReadableError')
  await button(page, 'Turn on camera').click()
  const problem = page.getByRole('alert')
  await expect(problem).toHaveText('Couldn’t start hand trackingTry again')
  await page.screenshot({ path: 'test-results/shots/corner-failed.png' })
  await fail('')
  await problem.getByRole('button', { name: 'Try again' }).click()
  await expect(problem).toHaveCount(0)
  await expect(page.locator('.hm-peek')).toContainText('Can’t find your hand', { timeout: 20_000 })

  await fail('NotAllowedError')
  await page.reload()
  await expect(problem).toContainText('Pinchword can’t use your camera')
  await expect(problem).toContainText('Then open Pinchword again.')
  await expect(page.getByText('Camera on')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/shots/corner-blocked.png' })
})

test('Copy text copies the whole text as typed and says so', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await script(page).fill(SCRIPT)
  await button(page, 'Copy text').click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SCRIPT)
  await expect(button(page, 'Copy text')).toBeVisible({ timeout: 3000 })
})

test('typing keeps the pointing layer under the letters, and the text survives a reload', async ({ page }) => {
  await openHands(page)
  const box = script(page)
  await box.focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('\n\nA new closing line, typed by hand.')
  await expect(page.getByText('97 words')).toBeVisible()
  const sizes = await page.evaluate(() => {
    const box = document.querySelector('.hm-edit-input')!.getBoundingClientRect()
    const mirror = document.querySelector('.hm-edit-mirror')!
    const last = Array.from([...mirror.querySelectorAll('[data-pid]')].at(-1)!.getClientRects()).at(-1)!
    // The span covers the letters. The textarea also includes half the line spacing below them.
    const leading = (parseFloat(getComputedStyle(mirror).lineHeight) - last.height) / 2
    return { box: box.height, mirror: mirror.getBoundingClientRect().height, lastBottom: last.bottom + leading, boxBottom: box.bottom }
  })
  expect(sizes.mirror).toBe(sizes.box)
  expect(Math.abs(sizes.boxBottom - sizes.lastBottom)).toBeLessThan(2)
  await browseTo(page, 'paragraph', 'A new closing line')
  await expect(page.locator('.hm-glow')).toHaveText('A new closing line, typed by hand.')
  await page.screenshot({ path: 'test-results/shots/editor-typed.png' })
  await page.reload()
  await expect(script(page)).toHaveValue(`${SCRIPT}\n\nA new closing line, typed by hand.`)
})

test('setup, camera and gestures stay outside the draft as the window changes size', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 400 })
  await page.goto('/')
  const panel = page.locator('.hm-side')
  const text = page.locator('.hm-text')
  const checkPanel = async (below: boolean) => {
    const area = (await text.boundingBox())!
    const controls = (await panel.boundingBox())!
    if (below) expect(controls.y).toBeGreaterThanOrEqual(area.y + area.height)
    else expect(controls.x).toBeGreaterThanOrEqual(area.x + area.width)
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true)
    await expect(button(page, 'Copy text')).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Mute gesture sounds').locator('svg')).toBeInViewport({ ratio: 1 })
  }
  await checkPanel(true)
  await page.screenshot({ path: 'test-results/shots/compact-setup.png' })
  await button(page, 'Try an example').click()
  await button(page, 'Turn on camera').click()
  await expect(page.locator('.hm-edge-down')).toBeVisible()
  await checkPanel(true)
  await expect(page.locator('.hm-legend small').first()).toBeHidden()
  await expect(page.getByText('Move it up or down. Open your hand to stop.')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: 'test-results/shots/compact-browse.png' })

  for (const viewport of [{ width: 801, height: 511 }, { width: 1440, height: 681 }]) {
    await page.setViewportSize(viewport)
    await checkPanel(false)
  }

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 1100, height: 900 })
  await expect(page.locator('.hm-legend small').first()).toBeVisible()
  await checkPanel(false)
  await holdShape(page, 'two')
  await pointAt(page, page.locator('[data-unit="sentence"]').nth(1))
  await expect(page.locator('.hm-glow')).toContainText('The man selling it')
  await page.screenshot({ path: 'test-results/shots/browse-dark.png' })
})
