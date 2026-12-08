import { expect, test, type Page, type Route } from '@playwright/test'
import { LENGTH_KEEP_LOOKBACK_MS } from '../src/hands/focus.ts'
import { POINTER_LOSS_MS, toScreen } from '../src/hands/pointer.ts'
import { makeHand } from '../src/hands/testHands.ts'
import { holdShape, openHands as openBrowse, closeHand, pointAt, previewOption, sendFrames, sendHand as send, sendPoint, grabKnob, KNOB_LEGEND } from './browseFixture.ts'

// The fake camera never shows a hand, so these tests feed gesture events through the dev only
// window.__handsEvent hook, and the model replies are stubbed.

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
  await expect(page).toHaveTitle('Gestiq')
  const hands = page.getByRole('main')
  await expect(hands.locator('.hm-label')).toHaveText('Gestiq')
  await expect(script(page)).toHaveAttribute('placeholder', 'Type or paste your text here')
  await expect(script(page)).toBeFocused()
  await expect(hands.getByText('Your text is saved in this browser only. When you ask for versions, your text is sent to Claude through the Claude CLI on this computer.')).toBeVisible()
  await expect(hands.getByText('0 words')).toBeVisible()
  await expect(hands.getByText('Edit with your hands')).toBeVisible()
  await expect(hands.getByText('Your camera turns on so this page can follow your hands. Video is processed in this browser and never uploaded or saved.')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/editor-empty.png' })
  await script(page).fill(SCRIPT)
  await expect(hands.getByText('Your text is saved in this browser only.', { exact: false })).toHaveCount(0)
  await expect(hands.getByText('90 words')).toBeVisible()
  const pointer = hands.locator('.hm-pointer')
  await expect(pointer).toHaveCount(0)
  await expect(hands.locator('.hm-legend')).toHaveCount(0)
  await button(page, 'Turn on camera').click()
  await expect(hands.getByText('Browsing paragraphs')).toBeVisible()
  await expect(hands.locator('.hm-text')).toContainText('I used to replace')
  await expect(hands.getByRole('button')).toHaveText(['Settings', 'Copy text'])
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
  const mapped = toScreen(first.landmarks[8]!)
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

test('close on a word, point to preview an alternative and close to keep', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of', 'all but', 'totally'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await closeHand(page)
  await expect(page.getByText('Finding other words. This takes about 10 seconds.')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/hands-2-loading.png' })
  expect(api.bodies[0]).toMatchObject({ word: 'basically', occurrence: 0 })
  expect(String(api.bodies[0]!.sentence)).toMatch(/^Everyone I knew/)
  await expect(page.getByText('Esc to leave')).toBeVisible()
  await sendPoint(page, { x: 300, y: 500 })
  await expect(page.locator('.hm-pointer')).toBeHidden()
  api.release()
  await expect(page.locator('.hm-mark')).toHaveText('basically')
  // The original is centered among six alternatives.
  await expect(page.locator('.hm-knob-option')).toHaveCount(7)
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.hm-legend')).toHaveText(KNOB_LEGEND)
  await previewOption(button(page, 'practically'))
  await expect(page.locator('.hm-knob-option[aria-pressed="true"]')).toHaveText('practically')
  await previewOption(button(page, 'totally'))
  await expect(page.locator('.hm-knob-option[aria-pressed="true"]')).toHaveText('totally')
  await previewOption(button(page, 'practically'))
  await expect(page.locator('.hm-mark')).toHaveText('practically')
  await page.screenshot({ path: 'test-results/shots/hands-3-word.png' })
  await closeHand(page)
  await expect(page.getByText('Browsing words')).toBeVisible()
  await expect(script(page)).toHaveValue(/look practically broken/)
})

test('close on a sentence, point at a tone and close to keep', async ({ page }) => {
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
  await closeHand(page)
  await expect(page.getByText('Writing warmer and colder versions. This takes about 10 seconds.')).toBeVisible()
  api.release()
  await expect(page.locator('.hm-legend')).toHaveText(KNOB_LEGEND)
  await expect(page.locator('.hm-label')).toHaveText('Sentence tone Original')
  await previewOption(button(page, 'Warm'))
  await expect(page.locator('.hm-label')).toHaveText('Sentence tone Warm')
  await expect(page.locator('.hm-knob-option[aria-pressed="true"]')).toHaveText('Warm')
  await page.waitForTimeout(500) // let the scramble settle for the screenshot
  await page.screenshot({ path: 'test-results/shots/hands-4-tone.png' })
  await closeHand(page)
  await expect(script(page)).toHaveValue(/Honestly, everyone I knew did it, and those ads made my old phone feel broken\./)
})

test('close on a paragraph, grab and turn, then keep the shorter version', async ({ page }) => {
  const api = stub(page, '**/api/variants', (body) => ({
    variants: (body.direction === 'shorter'
      ? ['Last year I added it all up: almost four thousand dollars over five years. A trip to Japan.', 'Last year I added it up: four thousand dollars in five years.', 'Four thousand dollars in five years.']
      : ['a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six', 'a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six seven eight', 'a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six seven eight nine ten']
    ).map((text, i) => ({ stop: i + 1, text })),
  }))
  await openHands(page)
  await browseTo(page, 'paragraph', 'Japan')
  await closeHand(page)
  await expect(page.getByText('Writing shorter and longer versions. This takes about 10 seconds.')).toBeVisible()
  api.release()
  await expect(page.locator('.hm-legend')).toHaveText(KNOB_LEGEND)
  expect(api.bodies.map((b) => b.direction).sort()).toEqual(['longer', 'shorter'])
  const turn = await grabKnob(page)
  await turn.nudge(-1)
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Shorter, 1 of 3')
  await turn.release()
  await page.waitForTimeout(LENGTH_KEEP_LOOKBACK_MS)
  await closeHand(page)
  await expect(script(page)).toHaveValue(/\n\nLast year I added it all up: almost four thousand dollars over five years\. A trip to Japan\.\n\n/)
})

test('finger counts leave options open and thumbs down leaves without keeping, including during loading', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await closeHand(page)
  api.release()
  await expect(page.locator('.hm-knob-option')).toHaveCount(5)
  await previewOption(button(page, 'practically'))
  await expect(page.getByText('Leave without keeping')).toBeVisible()
  await holdShape(page, 'four', button(page, 'practically'))
  await expect(page.locator('.hm-knob-option')).toHaveCount(5)
  await expect(page.locator('.hm-knob-option[aria-pressed="true"]')).toHaveText('practically')
  await send(page, { type: 'thumbsDown' })
  await expect(page.getByText('Browsing words')).toBeVisible()
  await expect(page.locator('.hm-knob-option')).toHaveCount(0)
  await expect(page.locator('.hm-glow')).toHaveCount(0)
  // In the text, Esc and thumbs down do nothing.
  await page.keyboard.press('Escape')
  await send(page, { type: 'thumbsDown' })
  await expect(page.getByText('Browsing words')).toBeVisible()
  await expect(script(page)).toHaveValue(/look basically broken/)

  await page.reload()
  // The camera was turned on before, so it starts straight away, on the saved text.
  await expect(page.getByText('Edit with your hands')).toHaveCount(0)
  await expect(page.getByText('Browsing paragraphs')).toBeVisible()
  await expect(script(page)).toHaveValue(SCRIPT)
  await browseTo(page, 'word', 'basically')
  const pending = stub(page, '**/api/words', () => ({ alternatives: ['nearly'] }))
  await closeHand(page)
  await expect(page.getByText('Finding other words. This takes about 10 seconds.')).toBeVisible()
  await send(page, { type: 'thumbsDown' })
  await expect(page.getByText('Browsing words')).toBeVisible()
  pending.release()
  await expect(page.locator('.hm-knob-option')).toHaveCount(0)
  await expect(script(page)).toHaveValue(/look basically broken/)
})

test('a kept change lands in the text box', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await closeHand(page)
  api.release()
  await expect(page.locator('.hm-knob-option')).toHaveCount(5)
  await previewOption(button(page, 'practically'))
  await closeHand(page)
  await expect(page.locator('.hm-text')).toContainText('look practically broken')
  await expect(script(page)).toHaveValue(/look practically broken/)
})

test('the word knob labels stay on screen for a word at the edge', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({
    alternatives: ['Back', 'A little later on', 'Afterwards, one evening', 'Eventually, after a while', 'Then one day', 'So then, last spring'],
  }))
  await page.setViewportSize({ width: 1000, height: 640 })
  await openHands(page)
  await browseTo(page, 'word', 'Then')
  await closeHand(page)
  api.release()
  await expect(page.locator('.hm-knob-option')).toHaveCount(7)
  const chips = page.locator('.hm-knob-option')
  const before = await chips.evaluateAll(nodes => nodes.map(node => (node as HTMLButtonElement).style.cssText))
  await previewOption(button(page, 'A little later on'))
  await expect(page.locator('.hm-knob-option[aria-pressed="true"]')).toHaveText('A little later on')
  expect(await chips.evaluateAll(nodes => nodes.map(node => (node as HTMLButtonElement).style.cssText))).toEqual(before)
  await page.screenshot({ path: 'test-results/shots/hands-6-knob-edge.png' })
  const out = await page.evaluate(() => {
    const top = document.querySelector('.hm-top')!.getBoundingClientRect().bottom
    const bottom = document.querySelector('.hm-legend')!.getBoundingClientRect().top
    return [...document.querySelectorAll('.hm-knob-option')]
      .map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.left < 0 || r.right > innerWidth || r.top < top || r.bottom > bottom)
      .map(({ t }) => t)
  })
  expect(out).toEqual([])
  const touching = await page.evaluate(() => {
    const rs = [...document.querySelectorAll('.hm-knob-option')].map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }))
    const hits: string[] = []
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i]!.r
        const b = rs[j]!.r
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) hits.push(`${rs[i]!.t} / ${rs[j]!.t}`)
      }
    return hits
  })
  expect(touching).toEqual([])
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
  await closeHand(page)
  await expect(page.locator('.hm-knob-option')).toHaveCount(7)
  await (await grabKnob(page)).nudge(-3)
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
  await closeHand(page)
  await expect(page.getByText('Couldn’t get shorter versions. Leave and open it again to retry.')).toBeVisible()
  await expect(page.locator('.hm-knob-option')).toHaveCount(4)
  const turn = await grabKnob(page)
  await turn.nudge(-1)
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Original')
  await turn.nudge(3)
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Longer, 3 of 3')
})

test('Not now leaves the camera off with a button to turn it on later', async ({ page }) => {
  await page.goto('/')
  await script(page).fill(SCRIPT)
  await button(page, 'Not now').click()
  await expect(page.getByText('Edit with your hands')).toHaveCount(0)
  await expect(page.locator('.hm-label')).toHaveText('Gestiq')
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Turn on camera', 'Settings', 'Copy text'])
  await button(page, 'Turn on camera').click()
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Settings', 'Copy text'])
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
    const last = [...mirror.querySelectorAll('[data-pid]')].at(-1)!.getBoundingClientRect()
    return { box: box.height, mirror: mirror.getBoundingClientRect().height, lastBottom: last.bottom, boxBottom: box.bottom }
  })
  expect(sizes.mirror).toBe(sizes.box)
  expect(Math.abs(sizes.boxBottom - sizes.lastBottom)).toBeLessThan(2)
  await browseTo(page, 'paragraph', 'A new closing line')
  await expect(page.locator('.hm-glow')).toHaveText('A new closing line, typed by hand.')
  await page.screenshot({ path: 'test-results/shots/editor-typed.png' })
  await page.reload()
  await expect(script(page)).toHaveValue(`${SCRIPT}\n\nA new closing line, typed by hand.`)
})
