import { expect, test, type Page, type Route } from '@playwright/test'

// The fake camera never shows a hand, so these tests feed gesture events through the dev only
// window.__handsEvent hook, and the model replies are stubbed.

const SCRIPT = [
  'I used to replace my phone every single year, and honestly I thought that was completely normal. Everyone I knew was doing it, the ads made the old one look basically broken, and I really liked having the newest thing in my pocket.',
  "Then last year I actually sat down and added it all up, and it came to almost four thousand dollars over five years. That's a trip to Japan.",
  "So here's what I do now. If you try it, tell me in the comments how much you saved.",
].join('\n\n')

type Ev = Record<string, unknown> & { type: string }
const send = (page: Page, ev: Ev) =>
  page.evaluate((e) => (window as unknown as { __handsEvent: (e: unknown) => void }).__handsEvent(e), ev)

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

async function openHands(page: Page) {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByLabel('Script').fill(SCRIPT)
  await page.getByLabel('Goal').fill('45')
  await page.getByRole('button', { name: 'Start editing' }).click()
  await page.getByRole('button', { name: 'Write with hands' }).click()
  await expect(page.getByText('Edit with your hands')).toBeVisible()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByText('Browsing words')).toBeVisible()
}

/** Sends a browse event whose fingertip maps onto `word` in the text column. */
async function browseTo(page: Page, unit: 'word' | 'sentence' | 'paragraph', word: string, heldMs = 0) {
  const at = await page.evaluate((w) => {
    const box = document.querySelector('.hm-text')!.getBoundingClientRect()
    const el = [...document.querySelectorAll<HTMLElement>('[data-ws]')].find((e) => e.textContent === w)!
    const r = el.getBoundingClientRect()
    return {
      x: 0.35 + ((r.left + r.width / 2 - box.left) / box.width) * 0.55,
      y: 0.15 + ((r.top + r.height / 2 - box.top) / box.height) * 0.65,
    }
  }, word)
  await send(page, { type: 'browse', unit, heldMs, ...at })
}

const fist = (page: Page) =>
  page.evaluate(() => (window as unknown as { __handsEvent: (e: unknown) => void }).__handsEvent({ type: 'fist', closedAt: performance.now() }))

const STEP = Math.PI / 12 // one ring item per 15 degrees of turn

/** Makes an L straight up, then turns it clockwise by `items` ring items. */
async function turn(page: Page, items: number) {
  await send(page, { type: 'pointL', angle: Math.PI / 2, x: 0.6, y: 0.4 })
  await send(page, { type: 'pointL', angle: Math.PI / 2 - items * STEP, x: 0.6, y: 0.4 })
}

/** An open hand, after the highlight has been steady long enough to count. */
async function openHand(page: Page, waitMs = 550) {
  await page.waitForTimeout(waitMs)
  await page.evaluate(() => (window as unknown as { __handsEvent: (e: unknown) => void }).__handsEvent({ type: 'open', openedAt: performance.now() }))
}

const paragraphText = (page: Page, i: number) => page.locator('[data-pid] textarea').nth(i)

test('hands mode explains the camera, then browses words, sentences and paragraphs', async ({ page }) => {
  const hosts = new Set<string>()
  page.on('request', (r) => hosts.add(new URL(r.url()).host))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await expect(page.locator('.hm-mark')).toHaveText('basically')
  await page.screenshot({ path: 'test-results/shots/hands-1-browse.png' })
  await browseTo(page, 'sentence', 'basically')
  await expect(page.getByText('Browsing sentences')).toBeVisible()
  await expect(page.locator('.hm-mark')).toHaveText(/^Everyone I knew was doing it/)
  await browseTo(page, 'paragraph', 'Japan')
  await expect(page.locator('.hm-mark')).toHaveText(/^Then last year/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Write with hands' })).toBeVisible()
  expect([...hosts].filter((h) => h !== new URL(page.url()).host)).toEqual([])
})

test('open on a word, turn the ring to an alternative, keep it with a fist', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of', 'all but', 'totally'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await openHand(page)
  await expect(page.getByText('Finding other words. This takes about 10 seconds.')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/hands-2-loading.png' })
  expect(api.bodies[0]).toMatchObject({ word: 'basically', occurrence: 0 })
  expect(String(api.bodies[0]!.sentence)).toMatch(/^Everyone I knew/)
  // While the choices load, hands are ignored and only Esc leaves.
  await expect(page.getByText('Esc to leave')).toBeVisible()
  await send(page, { type: 'browse', unit: 'paragraph', x: 0.6, y: 0.3, heldMs: 5000 })
  await fist(page)
  await expect(page.getByText('Finding other words. This takes about 10 seconds.')).toBeVisible()
  api.release()
  await expect(page.locator('.hm-mark')).toHaveText('basically')
  // The ring holds the original and six alternatives, with the original under the marker.
  await expect(page.locator('.hm-alt')).toHaveCount(7)
  await expect(page.locator('.hm-alt.on')).toHaveText('basically')
  await expect(page.locator('.hm-legend .now')).toHaveCount(0)
  // Turning one step clockwise brings up the first alternative; two steps back passes the original.
  await turn(page, 1)
  await expect(page.locator('.hm-alt.on')).toHaveText('practically')
  await expect(page.locator('.hm-legend .now')).toHaveText('LTurn to pick')
  await send(page, { type: 'pointL', angle: Math.PI / 2 + STEP, x: 0.6, y: 0.4 })
  await expect(page.locator('.hm-alt.on')).toHaveText('totally')
  await send(page, { type: 'pointL', angle: Math.PI / 2 - STEP, x: 0.6, y: 0.4 })
  await expect(page.locator('.hm-mark')).toHaveText('practically')
  await page.screenshot({ path: 'test-results/shots/hands-3-word.png' })
  await fist(page)
  await expect(page.getByText('Browsing words')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(paragraphText(page, 0)).toHaveValue(/look practically broken/)
})

test('open on a sentence, tilt an L hand for tone, keep it', async ({ page }) => {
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
  await openHand(page)
  await expect(page.getByText('Writing warmer and colder versions. This takes about 10 seconds.')).toBeVisible()
  api.release()
  await expect(page.getByText('Tilt left for cold, right for warm')).toBeVisible()
  // The tilt counts from where the L starts, even tilted; 20 degrees further right is one step warmer.
  const start = Math.PI / 3
  await send(page, { type: 'pointL', angle: start, x: 0.6, y: 0.5 })
  await expect(page.locator('.hm-label')).toHaveText('Sentence tone Original')
  // Dropping to one finger on the way doesn't leave the sentence.
  await send(page, { type: 'browse', unit: 'word', x: 0.4, y: 0.3, heldMs: 2000 })
  await send(page, { type: 'pointL', angle: start - Math.PI / 9, x: 0.6, y: 0.5 })
  await expect(page.locator('.hm-label')).toHaveText('Sentence tone Warm')
  await expect(page.locator('.hm-lbl.at')).toHaveText('Warm')
  await page.waitForTimeout(500) // let the knob and the scramble settle for the screenshot
  await page.screenshot({ path: 'test-results/shots/hands-4-tone.png' })
  await fist(page)
  await page.keyboard.press('Escape')
  await expect(paragraphText(page, 0)).toHaveValue(/Honestly, everyone I knew did it, and those ads made my old phone feel broken\./)
})

test('open on a paragraph, bring two L hands closer, keep the shorter version', async ({ page }) => {
  const api = stub(page, '**/api/variants', (body) => ({
    variants: (body.direction === 'shorter'
      ? ['Last year I added it all up: almost four thousand dollars over five years. A trip to Japan.', 'Last year I added it up: four thousand dollars in five years.', 'Four thousand dollars in five years.']
      : ['a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six', 'a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six seven eight', 'a b c d e f g h i j k l m n o p q r s t u v w x y z one two three four five six seven eight nine ten']
    ).map((text, i) => ({ stop: i + 1, text })),
  }))
  await openHands(page)
  await browseTo(page, 'paragraph', 'Japan')
  await openHand(page)
  await expect(page.getByText('Writing shorter and longer versions. This takes about 10 seconds.')).toBeVisible()
  api.release()
  await expect(page.getByText('Closer for shorter, apart for longer')).toBeVisible()
  expect(api.bodies.map((b) => b.direction).sort()).toEqual(['longer', 'shorter'])
  // The legend lights only while two hands are measuring.
  const lit = page.locator('.hm-legend .now')
  await expect(lit).toHaveCount(0)
  await send(page, { type: 'spanStart' })
  await expect(lit).toHaveText('LLCloser for shorter, apart for longer')
  await send(page, { type: 'spanMove', hands: 1.4 })
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Shorter, 3 of 3')
  // The last version either way is marked as the limit.
  const readout = page.locator('.hm-readout')
  await expect(readout).toHaveClass(/max/)
  await expect(readout.locator('em')).toHaveText('Shortest version')
  await send(page, { type: 'spanMove', hands: 3.0 })
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Longer, 2 of 3')
  await expect(readout).not.toHaveClass(/max/)
  await expect(readout.locator('em')).toHaveCount(0)
  await send(page, { type: 'spanMove', hands: 3.3 })
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Longer, 3 of 3')
  await expect(readout.locator('em')).toHaveText('Longest version')
  await send(page, { type: 'spanMove', hands: 1.9 })
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Shorter, 1 of 3')
  await page.screenshot({ path: 'test-results/shots/hands-5-length.png' })
  await fist(page)
  await page.keyboard.press('Escape')
  await expect(paragraphText(page, 1)).toHaveValue('Last year I added it all up: almost four thousand dollars over five years. A trip to Japan.')
})

test('browse shapes never leave a focus, thumbs down leaves without keeping, and Escape leaves first, then exits', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await openHand(page)
  api.release()
  await expect(page.locator('.hm-alt')).toHaveCount(5)
  await turn(page, 1)
  await expect(page.getByText('Leave without keeping')).toBeVisible()
  // One, two or three fingers, however long, change nothing while focused.
  await send(page, { type: 'browse', unit: 'word', x: 0.6, y: 0.3, heldMs: 5000 })
  await send(page, { type: 'browse', unit: 'paragraph', x: 0.6, y: 0.3, heldMs: 5000 })
  await expect(page.locator('.hm-alt')).toHaveCount(5)
  await expect(page.locator('.hm-alt.on')).toHaveText('practically')
  await send(page, { type: 'thumbsDown' })
  await expect(page.getByText('Browsing words')).toBeVisible()
  await expect(page.locator('.hm-alt')).toHaveCount(0)
  await expect(page.locator('.hm-mark')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(paragraphText(page, 0)).toHaveValue(/look basically broken/)

  await page.getByRole('button', { name: 'Write with hands' }).click()
  // The camera was already explained, so it starts straight away.
  await expect(page.getByText('Browsing words')).toBeVisible()
  await browseTo(page, 'word', 'basically')
  // A fist or a pinch never focuses; an open hand does.
  await fist(page)
  await send(page, { type: 'pinch', x: 0.5, y: 0.5 })
  await expect(page.getByText('Browsing words')).toBeVisible()
  await openHand(page)
  await expect(page.getByText('Finding other words. This takes about 10 seconds.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Browsing words')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Write with hands' })).toBeVisible()
})

test('thumbs down undoes the last kept change', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await openHand(page)
  api.release()
  await expect(page.locator('.hm-alt')).toHaveCount(5)
  await turn(page, 1)
  await fist(page)
  await expect(page.locator('.hm-text')).toContainText('look practically broken')
  await send(page, { type: 'thumbsDown' })
  await expect(page.locator('.hm-text')).toContainText('look basically broken')
})

test('a closed or open hand after a failed request tries again', async ({ page }) => {
  let calls = 0
  await page.route('**/api/words', (route) =>
    ++calls < 3
      ? route.fulfill({ status: 502, json: { error: 'down' } })
      : route.fulfill({ json: { alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] } }),
  )
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await openHand(page)
  await expect(page.getByText('Close your hand to try again.', { exact: false })).toBeVisible()
  await fist(page)
  await expect.poll(() => calls).toBe(2)
  await expect(page.getByText('Close your hand to try again.', { exact: false })).toBeVisible()
  await openHand(page)
  await expect(page.locator('.hm-alt')).toHaveCount(5)
  expect(calls).toBe(3)
})

test('the word ring stays on screen for a word at the edge', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({
    alternatives: ['Back', 'A little later on', 'Afterwards, one evening', 'Eventually, after a while', 'Then one day', 'So then, last spring'],
  }))
  await page.setViewportSize({ width: 1000, height: 640 })
  await openHands(page)
  await browseTo(page, 'word', 'Then')
  await openHand(page)
  api.release()
  await expect(page.locator('.hm-alt')).toHaveCount(7)
  await turn(page, 2)
  // Rest the ring with half a turn on, where labels sit between their places.
  await send(page, { type: 'pointL', angle: Math.PI / 2 - 2.4 * STEP, x: 0.6, y: 0.4 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/shots/hands-6-ring-edge.png' })
  const out = await page.evaluate(() => {
    const top = document.querySelector('.hm-top')!.getBoundingClientRect().bottom
    const bottom = document.querySelector('.hm-legend')!.getBoundingClientRect().top
    return [...document.querySelectorAll('.hm-alt')]
      .map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.left < 0 || r.right > innerWidth || r.top < top || r.bottom > bottom)
      .map(({ t }) => t)
  })
  expect(out).toEqual([])
  const touching = await page.evaluate(() => {
    const rs = [...document.querySelectorAll('.hm-alt')].map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }))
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

test('opening the hand from one finger focuses the word, not the paragraph it passes through', async ({ page }) => {
  const api = stub(page, '**/api/words', () => ({ alternatives: ['practically', 'pretty much', 'nearly', 'kind of'] }))
  await openHands(page)
  await browseTo(page, 'word', 'basically')
  await page.waitForTimeout(500)
  // Two and three fingers flash by while the hand opens.
  await browseTo(page, 'sentence', 'basically')
  await browseTo(page, 'paragraph', 'basically')
  await openHand(page, 250)
  await expect(page.getByText('Finding other words. This takes about 10 seconds.')).toBeVisible()
  expect(api.bodies[0]).toMatchObject({ word: 'basically' })
})

test('on the dev server, R records what the tracker sees and saves it as a file', async ({ page }) => {
  await openHands(page)
  await page.keyboard.press('r')
  await expect(page.getByText('Recording hands. Press R again to save.')).toBeVisible()
  await page.waitForTimeout(300)
  const saved = page.waitForEvent('download')
  await page.keyboard.press('r')
  const file = await saved
  expect(file.suggestedFilename()).toMatch(/^hands-.*\.json$/)
  const frames = JSON.parse(await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8')) as unknown[]
  expect(frames.length).toBeGreaterThan(0)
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
  await openHand(page)
  await expect(page.getByText('Closer for shorter, apart for longer')).toBeVisible()
  await send(page, { type: 'spanStart' })
  await send(page, { type: 'spanMove', hands: 1.4 })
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
  await openHand(page)
  await expect(page.getByText("Couldn't get shorter versions. Leave and focus again to retry.")).toBeVisible()
  await send(page, { type: 'spanStart' })
  await send(page, { type: 'spanMove', hands: 3.3 })
  await expect(page.locator('.hm-label')).toHaveText('Paragraph length Longer, 3 of 3')
})
