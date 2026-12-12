import { expect, test, type Page } from '@playwright/test'
import type { HandFrame } from '../src/camera/gestures.ts'
import { LEVEL_HOLD_MS } from '../src/hands/level.ts'
import { wordCount } from '../src/lib/doc.ts'
import { INSTALL_PAGES } from '../src/lib/engines.ts'
import { makeHand } from '../src/hands/testHands.ts'
import { handOver, holdShape, installPageFrom, pointAt, pointAwayFromOptions, moveHand, openHands, pinch, sendFrames, sendHand, sendPoint, turnOptions, thumbsDown, OPTIONS_LEGEND, targetPoint } from './browseFixture.ts'

const SCRIPT = [
  'I used to replace my phone every single year. Everyone I knew was doing it, and the ads made the old one look basically broken.',
  'Last year I added it all up. Four thousand dollars in five years.',
  'Even a new battery would have been cheaper.',
].join('\n\n')
const LONG_SCRIPT = Array.from({ length: 28 }, (_, i) =>
  `Paragraph ${i + 1} has enough words to fill several lines. There is more to read below.`,
).join('\n\n')
const FIST_INSTRUCTION = 'Make a fist to scroll Move it up or down. Open your hand to stop.'

const paragraph = (page: Page, phrase: string) => page.locator('[data-unit="paragraph"]').filter({ hasText: phrase })
const sentence = (page: Page, phrase: string) => page.locator('[data-unit="sentence"]').filter({ hasText: phrase })
const word = (page: Page, phrase: string) => page.locator('[data-unit="word"]').and(page.getByText(phrase, { exact: true }))
const currentLevel = (page: Page) => page.locator('.hm-legend .now [data-level]')
const glow = (page: Page) => page.locator('.hm-glow')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const mark = (page: Page) => page.locator('.hm-mark')
const label = (page: Page) => page.locator('.hm-label')
const draft = (page: Page) => page.getByLabel('Text')
const lengthOption = (page: Page, label: 'Shorter' | 'Original' | 'Longer', text: string) => {
  const count = wordCount(text)
  return button(page, `${label} ${count} ${count === 1 ? 'word' : 'words'}`)
}

const WORD_OPTIONS = ['practically', 'pretty much', 'nearly', 'kind of', 'all but', 'totally']
const TONE_OPTIONS = [
  { step: -2, text: 'It was a widespread habit.' },
  { step: -1, text: 'Most people I knew did it.' },
  { step: 1, text: 'Honestly, everyone I knew did it, and those ads made my old phone feel broken.' },
  { step: 2, text: 'Everyone I loved was doing it, and the ads made my poor old phone feel broken.' },
]
const ORIGINAL_PARAGRAPH = 'Last year I added it all up. Four thousand dollars in five years.'
const SHORTER = ['I added up my spending over five years.', 'Four thousand dollars in five years.', 'Four thousand dollars.']
const LONGER = [
  'Last year I finally sat down and counted how much I had spent on phones over five years.',
  'Last year I pulled up my receipts and added up how much I had spent on phones over the previous five years.',
  'Last year I dug out all my old receipts and went through them one by one to see how much five years of buying phones had really cost me.',
]

const stubWords = (page: Page) => page.route('**/api/words', route => route.fulfill({ json: { alternatives: WORD_OPTIONS } }))
const stubTones = (page: Page) => page.route('**/api/tone', route => route.fulfill({ json: { tones: TONE_OPTIONS } }))
const stubLengths = (page: Page) => page.route('**/api/variants', route => {
  const { direction } = route.request().postDataJSON() as { direction: string }
  const texts = direction === 'shorter' ? SHORTER : LONGER
  return route.fulfill({ json: { variants: texts.map((text, index) => ({ text, stop: index + 1 })) } })
})

/** Check the lines themselves, since the text block also contains the space for the menu. */
async function expectClearText(page: Page) {
  const overlap = await page.locator('.hm-doc').evaluate(doc => {
    const menu = doc.querySelector('.hm-pop')!.getBoundingClientRect()
    const text = document.createTreeWalker(doc.querySelector('.hm-read')!, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (text.nextNode()) {
      range.selectNodeContents(text.currentNode)
      for (const line of range.getClientRects()) {
        if (line.width && line.top < menu.bottom && line.bottom > menu.top) return text.currentNode.textContent
      }
    }
    return null
  })
  expect(overlap).toBeNull()
}

async function openWordOptions(page: Page, original = 'basically') {
  if (await currentLevel(page).textContent() !== 'Words') await holdShape(page, 'one')
  await pointAt(page, word(page, original))
  await pinch(page)
}

async function openToneOptions(page: Page, phrase = 'Everyone I knew') {
  if (await currentLevel(page).textContent() !== 'Sentences') await holdShape(page, 'two')
  await pointAt(page, sentence(page, phrase))
  await pinch(page)
}

async function openLengthOptions(page: Page, phrase = 'Last year') {
  await pointAt(page, paragraph(page, phrase))
  await pinch(page)
}

test('finger counts change the glow throughout the script at the same text size', async ({ page }) => {
  await openHands(page, SCRIPT)
  const legend = page.locator('.hm-legend')
  const lit = legend.locator('.now span')
  const paragraphs = page.locator('.hm-edit-mirror [data-pid]')
  const fontSize = await paragraphs.first().evaluate(el => getComputedStyle(el).fontSize)
  const bounds = () => paragraphs.evaluateAll(nodes => nodes.map(node => {
    const { left, top, right, bottom } = node.getBoundingClientRect()
    return [left, top, right, bottom]
  }))
  // Inline spans snap their parts to 1/64 px, so a line split into more spans can end a fraction of a pixel later.
  const sameLayout = (now: number[][]) => {
    expect(now).toHaveLength(originalBounds.length)
    now.forEach((box, i) => box.forEach((n, j) => expect(n).toBeCloseTo(originalBounds[i]![j]!, 0)))
  }
  const originalBounds = await bounds()

  await expect(legend.locator('div > span')).toHaveText([
    'Words', 'Sentences', 'Paragraphs', 'Pinch to open', FIST_INSTRUCTION,
  ])
  await expect(legend.locator('small')).toHaveText(['1 finger', '2 fingers', '4 fingers'])
  await expect(legend.locator('svg')).toHaveCount(5)
  await expect(lit).toHaveText('Paragraphs')
  await pointAt(page, paragraph(page, 'Last year'))
  await expect(glow(page)).toHaveText(/^Last year/)

  await holdShape(page, 'two')
  await expect(currentLevel(page)).toHaveText('Sentences')
  await expect(lit).toHaveText('Sentences')
  await expect(label(page)).toHaveText('Browsing sentences')
  await expect(page.locator('[data-unit="sentence"]')).toHaveCount(5)
  await pointAt(page, sentence(page, 'I used to replace'))
  await expect(glow(page)).toHaveText('I used to replace my phone every single year.')
  await pointAt(page, sentence(page, 'Even a new battery'))
  await expect(glow(page)).toHaveText('Even a new battery would have been cheaper.')
  await expect(glow(page)).toHaveCSS('font-size', fontSize)
  sameLayout(await bounds())

  await holdShape(page, 'one')
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(lit).toHaveText('Words')
  await expect(label(page)).toHaveText('Browsing words')
  await expect(paragraphs).toHaveText(SCRIPT.split('\n\n'))
  await pointAt(page, word(page, 'basically'))
  await expect(glow(page)).toHaveText('basically')
  await pointAt(page, word(page, 'battery'))
  await expect(glow(page)).toHaveText('battery')
  await expect(glow(page)).toHaveCSS('font-size', fontSize)
  sameLayout(await bounds())
  await page.screenshot({ path: 'test-results/shots/browse-words.png' })

  await holdShape(page, 'four')
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await expect(lit).toHaveText('Paragraphs')
})

test('one finger changes level directly and keeps the scrolled part of the script visible', async ({ page }) => {
  await openHands(page, LONG_SCRIPT)
  const text = page.locator('.hm-text')
  const target = paragraph(page, 'Paragraph 15 has')
  await target.scrollIntoViewIfNeeded()
  const originalScroll = await text.evaluate(el => el.scrollTop)
  expect(originalScroll).toBeGreaterThan(0)
  await holdShape(page, 'one', target)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(glow(page)).toBeInViewport()
  await expect(glow(page).locator('..')).toContainText('Paragraph 15')
  expect(await text.evaluate(el => el.scrollTop)).toBe(originalScroll)
})

test('a pinch resets the level hold and freezes the glow even as finger counts flicker', async ({ page }) => {
  await openHands(page, SCRIPT)
  const first = paragraph(page, 'I used to replace')
  await pointAt(page, first)
  const point = await targetPoint(first)
  await sendPoint(page, { ...point, shape: 'two' })
  const moved = await targetPoint(paragraph(page, 'Last year'))
  await sendPoint(page, { ...moved, shape: 'one', pinching: true })
  await sendPoint(page, { ...moved, shape: 'two', pinching: true })
  await page.waitForTimeout(LEVEL_HOLD_MS)
  await sendPoint(page, { ...moved, shape: 'two', pinching: true })
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await expect(glow(page)).toHaveText(/^I used to replace/)

  await sendPoint(page, { ...point, shape: 'two' })
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await page.waitForTimeout(LEVEL_HOLD_MS)
  await sendPoint(page, { ...point, shape: 'two' })
  await expect(currentLevel(page)).toHaveText('Sentences')
})

test('a fist in the middle scrolls by the distance it moves until the hand opens', async ({ page }) => {
  await openHands(page, LONG_SCRIPT)
  const text = page.locator('.hm-text')
  const scrollTop = () => text.evaluate(el => el.scrollTop)
  const up = page.locator('.hm-edge-up')
  const down = page.locator('.hm-edge-down')
  const active = page.locator('.hm-legend .now')
  await expect(up).toHaveCount(0)
  await expect(down).toBeVisible()

  await pointAt(page, paragraph(page, 'Paragraph 1 has'))
  await expect(glow(page)).toHaveText(/^Paragraph 1 /)
  const fist = { ...await targetPoint(text), fist: true }
  await sendPoint(page, fist)
  await expect(active).toHaveText(FIST_INSTRUCTION)
  await expect(glow(page)).toHaveCount(0)
  expect(await scrollTop()).toBe(0)
  await pinch(page)
  await expect(label(page)).toHaveText('Browsing paragraphs')

  await sendPoint(page, { ...fist, y: fist.y + 120 })
  expect(await scrollTop()).toBe(120)
  await expect(up).toBeVisible()
  await expect(down).toBeVisible()
  await expect(up.locator('span')).toHaveCSS('opacity', '0.55')
  await expect(down.locator('span')).toHaveCSS('opacity', '0.55')
  await expect(up).not.toHaveAttribute('data-lit')
  await expect(down).not.toHaveAttribute('data-lit')

  await sendPoint(page, { ...fist, y: fist.y + 75 })
  expect(await scrollTop()).toBe(75)
  const sideways = { ...fist, x: fist.x + 60, y: fist.y + 75 }
  await sendPoint(page, sideways)
  await sendPoint(page, sideways)
  expect(await scrollTop()).toBe(75)
  await expect(active).toHaveText(FIST_INSTRUCTION)
  await expect(glow(page)).toHaveCount(0)

  await sendPoint(page, { x: sideways.x, y: sideways.y, open: true })
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  const repositioned = { x: fist.x, y: fist.y - 100 }
  await sendPoint(page, { ...repositioned, open: true })
  await sendPoint(page, { ...repositioned, fist: true })
  await expect(active).toHaveText(FIST_INSTRUCTION)
  expect(await scrollTop()).toBe(75)
  await sendPoint(page, { ...repositioned, y: repositioned.y + 30, fist: true })
  expect(await scrollTop()).toBe(105)
})

test('a still fist at the edge does not scroll, and moving over the toolbar picks nothing', async ({ page }) => {
  await page.clock.install()
  await openHands(page, LONG_SCRIPT)
  const text = page.locator('.hm-text')
  const scrollTop = () => text.evaluate(el => el.scrollTop)
  const box = (await text.boundingBox())!
  const edge = { x: box.x + box.width / 2, y: Math.round(box.y + box.height - 4), fist: true }
  const active = page.locator('.hm-legend .now')
  await text.evaluate((el, y) => { el.scrollTop = y }, edge.y)
  await sendPoint(page, edge)
  await page.clock.runFor(500)
  await sendPoint(page, edge)
  expect(await scrollTop()).toBe(edge.y)
  await expect(active).toHaveText(FIST_INSTRUCTION)

  const settings = button(page, 'Settings')
  const toolbar = await targetPoint(settings)
  const toolbarY = Math.round(toolbar.y)
  await sendPoint(page, { x: toolbar.x, y: toolbarY, fist: true })
  expect(await scrollTop()).toBe(toolbarY)
  await expect(page.locator('[data-picked], .hm-glow')).toHaveCount(0)
  await pinch(page)
  await expect(page.getByRole('dialog', { name: 'Model settings' })).toHaveCount(0)

  await sendPoint(page, { type: 'lost' })
  await expect(page.locator('.hm-pointer')).toBeHidden()
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  const center = await targetPoint(text)
  await sendPoint(page, { ...center, fist: true })
  expect(await scrollTop()).toBe(toolbarY)
  await sendPoint(page, { ...center, y: center.y + 30, fist: true })
  expect(await scrollTop()).toBe(toolbarY + 30)
})

test('overlapping pinches leave the browse level unchanged and open nothing', async ({ page }) => {
  const versions: string[] = []
  page.on('request', request => {
    if (/^\/api\/(variants|tone|words)$/.test(new URL(request.url()).pathname)) versions.push(request.url())
  })
  await openHands(page, SCRIPT)
  await pointAt(page, paragraph(page, 'I used to replace'))

  const t = await page.evaluate(() => performance.now())
  const hand = (cx: number, pinchRatio: number) => makeHand({ shape: 'two', cx, pinchRatio })
  const frames: HandFrame[] = [
    { t, hands: [hand(0.42, 0.1)] },
    { t: t + 20, hands: [hand(0.42, 0.1), hand(0.58, 0.1)] },
    { t: t + 40, hands: [hand(0.42, 0.1), hand(0.58, 0.1)] },
    { t: t + 60, hands: [hand(0.37, 0.1), hand(0.63, 0.1)] },
    { t: t + 80, hands: [hand(0.37, 0.1), hand(0.63, 0.1)] },
  ]
  await sendFrames(page, frames)
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await sendFrames(page, [
    { t: t + 240, hands: [hand(0.37, 0.5), hand(0.63, 0.1)] },
    { t: t + 300, hands: [hand(0.37, 0.5), hand(0.63, 0.5)] },
  ])
  await expect(label(page)).toHaveText('Browsing paragraphs')
  expect(versions).toEqual([])
})

test('lowering the hand hides the pointer and keeps the last glow', async ({ page }) => {
  const hosts = new Set<string>()
  page.on('request', request => hosts.add(new URL(request.url()).host))
  const model = page.waitForResponse(response => new URL(response.url()).pathname === '/models/hand_landmarker.task')
  await openHands(page, SCRIPT)
  const response = await model
  expect(response.ok()).toBe(true)
  expect(new URL(response.url()).host).toBe(new URL(page.url()).host)

  const first = paragraph(page, 'I used to replace')
  const second = paragraph(page, 'Last year')
  const pointer = page.locator('.hm-pointer')
  await pointAt(page, first)
  await expect(glow(page)).toHaveText(/^I used to replace/)
  await expect(pointer).toBeVisible()
  await sendPoint(page, { type: 'lost' })
  await expect(pointer).toBeHidden()
  await pinch(page)
  await expect(glow(page)).toHaveText(/^I used to replace/)
  await expect(label(page)).toHaveText('Browsing paragraphs')

  await pointAt(page, second)
  await expect(pointer).toBeVisible()
  await expect(glow(page)).toHaveText(/^Last year/)
  expect([...hosts]).toEqual([new URL(page.url()).host])
})

test('the ring shrinks as the pointing hand pinches, and its tap opens the glowing word', async ({ page }) => {
  const requested: unknown[] = []
  await page.route('**/api/words', route => {
    requested.push(route.request().postDataJSON())
    return route.fulfill({ json: { alternatives: WORD_OPTIONS } })
  })
  await openHands(page, SCRIPT)
  await holdShape(page, 'one')
  const original = word(page, 'basically')
  await pointAt(page, original)
  await expect(glow(page)).toHaveText('basically')

  const pointer = page.locator('.hm-pointer')
  const { cx, cy } = await handOver(page, original)
  const owner = makeHand({ cx, cy })
  const other = (pinchRatio: number) => makeHand({ shape: 'pinch', handedness: 'Right', cx: 0.75, pinchRatio })
  const t = await page.evaluate(() => performance.now())
  await sendFrames(page, [
    { t, hands: [owner] },
    { t: t + 20, hands: [other(0.1), owner] },
    { t: t + 40, hands: [owner, other(0.1)] },
  ])
  await expect(pointer).toHaveAttribute('aria-hidden', 'true')
  await expect(pointer).toHaveClass('hm-pointer')
  await expect(pointer).toHaveCSS('width', '22px')
  await expect(glow(page)).toHaveText('basically')
  await sendFrames(page, [{ t: t + 70, hands: [owner, other(0.8)] }])
  await expect(label(page)).toHaveText('Browsing words')
  expect(requested).toEqual([])

  const closing = makeHand({ shape: 'pinch', cx, cy, pinchRatio: 0.46 })
  await sendFrames(page, [{ t: t + 90, hands: [closing] }])
  await expect(pointer).toHaveClass('hm-pointer')
  await expect(pointer).toHaveCSS('width', '17px')
  const pinched = makeHand({ shape: 'pinch', cx, cy, pinchRatio: 0.1 })
  await sendFrames(page, [{ t: t + 110, hands: [pinched] }, { t: t + 130, hands: [pinched] }])
  await expect(pointer).toHaveClass('hm-pointer filled')
  await expect(pointer).toHaveCSS('width', '10px')
  await expect(glow(page)).toHaveText('basically')
  await sendFrames(page, [{ t: t + 180, hands: [owner] }])
  await expect(pointer).toHaveClass('hm-pointer')
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  expect(requested).toMatchObject([{ word: 'basically' }])
})

test('a tap from the other hand does nothing in browse or options', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await holdShape(page, 'one')
  await pointAt(page, word(page, 'basically'))
  await expect(glow(page)).toHaveText('basically')
  await pinch(page, false)
  await expect(label(page)).toHaveText('Browsing words')
  await expect(page.locator('.hm-card, .hm-strip')).toHaveCount(0)

  await pinch(page)
  const alternative = button(page, 'totally')
  await expect(alternative).toBeVisible()
  await turnOptions(page, 'left')
  await expect(mark(page)).toHaveText('totally')
  await pinch(page, false)
  await expect(alternative).toHaveAttribute('aria-pressed', 'true')

  await pinch(page)
  await expect(page.locator('.hm-strip')).toHaveCount(0)
  await expect(draft(page)).toHaveValue(SCRIPT.replace('basically', 'totally'))
})

test('moving the pointer over word buttons leaves the preview in place', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  const alternative = button(page, 'totally')
  await expect(alternative).toBeVisible()
  await turnOptions(page, 'left')
  await expect(alternative).toHaveAttribute('aria-pressed', 'true')
  for (const name of ['all but', 'basically']) {
    const option = button(page, name)
    await expect(option).toBeInViewport()
    const point = { ...await targetPoint(option), shape: 'one' } as const
    await sendPoint(page, point)
    await page.waitForTimeout(200)
    await sendPoint(page, point)
    await expect(alternative).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(mark(page)).toHaveText('totally')
  await expectClearText(page)
  await page.screenshot({ path: 'test-results/shots/word-strip-preview.png', style: '.hm-video { visibility: hidden }' })
  const last = await targetPoint(button(page, 'basically'))
  await sendPoint(page, { x: last.x, y: last.y + 250 })
  await pinch(page)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(draft(page)).toHaveValue(SCRIPT.replace('basically', 'totally'))
})

test('a narrow word strip keeps a wrapped preview and its choice visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await page.route('**/api/words', route => route.fulfill({ json: {
    alternatives: ['practically', 'virtually', 'more or less', 'almost entirely'],
  } }))
  await openHands(page, 'The ads made the old phone look basically broken.')
  await openWordOptions(page)
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  await turnOptions(page, 'left')
  await expect(mark(page)).toHaveText('almost entirely')
  const lines = await mark(page).evaluate(el => Array.from(el.getClientRects(), line => line.bottom))
  expect(lines.length).toBeGreaterThan(1)
  await expect.poll(async () => (await page.locator('.hm-strip').boundingBox())!.y).toBeGreaterThan(lines.at(-1)!)
  await expect(button(page, 'almost entirely')).toBeInViewport({ ratio: 1 })
  await sendPoint(page, { type: 'lost' })
  await expectClearText(page)
  await page.screenshot({ path: 'test-results/shots/word-narrow.png' })
})

test('grabbing like a dial and turning steps through the options, and a pinch keeps the last one', async ({ page }) => {
  await stubTones(page)
  await openHands(page, SCRIPT)
  await openToneOptions(page)
  const pressed = page.locator('.hm-strip .hm-option[aria-pressed="true"]')
  const ring = page.locator('.hm-pointer')
  await expect(pressed).toHaveText('Original')

  let angle = 0
  const move = async (shape: 'flat' | 'grab', to: number) => {
    await moveHand(page, shape, angle, to)
    angle = to
  }
  await move('flat', 0)
  await expect(ring).not.toHaveClass(/dial/)
  await move('grab', 0)
  await expect(ring).toHaveClass(/dial/)
  await expect(page.locator('.hm-legend > div > span')).toHaveText([
    'Turn your wrist to preview options', 'Open your hand to let go', 'Pinch to keep',
  ])
  await expect(page.locator('.hm-legend .now')).toHaveText('Turn your wrist to preview options')
  await expect(ring).toHaveCSS('width', '44px')
  const place = await ring.evaluate(el => el.style.transform)
  await move('grab', 25)
  await expect(pressed).toHaveText('Warm')
  await move('grab', 45)
  await expect(pressed).toHaveText('Warmer')
  expect(await ring.evaluate(el => el.style.transform)).toBe(place)
  await page.screenshot({ path: 'test-results/shots/dial.png', style: '.hm-video { visibility: hidden }' })
  // Past the last option it stays there, and a small turn back already moves.
  await move('grab', 75)
  await expect(pressed).toHaveText('Warmer')
  await move('grab', 55)
  await expect(pressed).toHaveText('Warm')
  await move('flat', 55)
  await expect(ring).not.toHaveClass(/dial/)
  await expect(page.locator('.hm-legend .now')).toHaveCount(0)
  await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
  await move('flat', 0)
  await expect(pressed).toHaveText('Warm')

  await pointAwayFromOptions(page)
  await pinch(page)
  await expect(sentence(page, TONE_OPTIONS[2]!.text)).toBeVisible()
})

for (const [shape, pinched, kind] of [['two', 'pinchTwo', 'sentence'], ['two', 'pinchFour', 'sentence'], ['flat', 'pinchFour', 'paragraph'], ['flat', 'pinchTwo', 'paragraph']] as const) {
  test(`${pinched} from ${shape} fingers opens the ${kind} and keeps the choice`, async ({ page }) => {
    await stubTones(page)
    await stubLengths(page)
    await openHands(page, SCRIPT)
    const place = await handOver(page, page.locator('[data-unit]').first())
    const hold = (pose: typeof shape | typeof pinched) => moveHand(page, pose, 0, 0, place)
    await hold(shape)
    await expect(label(page)).toHaveText(`Browsing ${kind}s`)
    await expect(glow(page)).toHaveAttribute('data-unit', kind)
    await hold(shape)
    await hold(pinched)
    await expect(glow(page)).toHaveAttribute('data-unit', kind)
    await hold(shape)
    await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
    // Wait out the pause after a click, then pinch away from the options.
    for (const pose of [shape, shape, shape, pinched, shape] as const) await moveHand(page, pose, 0)
    await expect(label(page)).toHaveText(`Browsing ${kind}s`)
  })
}

test('letting go of a small dial with the thumb on the fingertips keeps nothing once it has turned', async ({ page }) => {
  await stubTones(page)
  await openHands(page, SCRIPT)
  await openToneOptions(page)
  // The dial only turns once the options are in.
  await expect(page.locator('.hm-strip .hm-option')).toHaveText(['Colder', 'Cold', 'Original', 'Warm', 'Warmer'])
  const pressed = page.locator('.hm-strip .hm-option[aria-pressed="true"]')
  await moveHand(page, 'flat', 0)
  await moveHand(page, 'pinchFour', 0)
  await moveHand(page, 'pinchFour', 0, 25)
  await expect(pressed).toHaveText('Warm')
  await moveHand(page, 'flat', 25)
  await moveHand(page, 'flat', 25, 0)
  await expect(pressed).toHaveText('Warm')
  await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
})

test('turning to a warmer tone underlines changed words and a pinch keeps it', async ({ page }) => {
  await stubTones(page)
  await openHands(page, SCRIPT)
  await openToneOptions(page)
  await expect(page.locator('.hm-strip .hm-option')).toHaveText(['Colder', 'Cold', 'Original', 'Warm', 'Warmer'])
  await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
  const warm = button(page, 'Warm')
  await turnOptions(page, 'right')
  await expect(warm).toHaveAttribute('aria-pressed', 'true')
  await expect(label(page)).toHaveText('Sentence tone Warm')
  const rewritten = TONE_OPTIONS[2]!.text
  await expect(page.locator('.hm-read')).toHaveText(SCRIPT.replace(
    'Everyone I knew was doing it, and the ads made the old one look basically broken.',
    rewritten,
  ))
  await expect(page.locator('.hm-tone-changed').first()).toHaveCSS('text-decoration-line', 'underline')
  await expectClearText(page)
  await page.screenshot({ path: 'test-results/shots/tone-strip-preview.png', style: '.hm-video { visibility: hidden }' })
  await pinch(page)
  await expect(currentLevel(page)).toHaveText('Sentences')
  await expect(sentence(page, rewritten)).toBeVisible()
})

test('length options show word counts, preview in place and keep with a pinch', async ({ page }) => {
  await stubLengths(page)
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  await expect(page.locator('.hm-legend > div > span')).toHaveText(OPTIONS_LEGEND)
  const strip = page.locator('.hm-strip')
  await expect(strip.getByRole('button', { name: /^Shorter/ })).toHaveCount(3)
  await expect(strip.getByRole('button', { name: /^Longer/ })).toHaveCount(3)
  const versions = [...SHORTER.slice().reverse(), ORIGINAL_PARAGRAPH, ...LONGER]
  await expect(strip.locator('.hm-option small')).toHaveText(versions.map(text => wordCount(text) + ' words'))
  await expect(lengthOption(page, 'Original', ORIGINAL_PARAGRAPH)).toHaveAttribute('aria-pressed', 'true')

  const longer = lengthOption(page, 'Longer', LONGER[2]!)
  await turnOptions(page, 'right', 3)
  await expect(longer).toHaveAttribute('aria-pressed', 'true')
  await expect(label(page)).toHaveText('Paragraph length Longer, 3 of 3')

  const shorter = lengthOption(page, 'Shorter', SHORTER[1]!)
  await turnOptions(page, 'left', 5)
  await expect(shorter).toHaveAttribute('aria-pressed', 'true')
  await expect(label(page)).toHaveText('Paragraph length Shorter, 2 of 3')
  const changed = SCRIPT.replace(ORIGINAL_PARAGRAPH, SHORTER[1]!)
  await expect(page.locator('.hm-read')).toHaveText(changed)
  await expect(page.locator('.hm-right').getByText(wordCount(changed) + ' words')).toBeVisible()
  await expectClearText(page)
  await page.screenshot({ path: 'test-results/shots/length-strip-preview.png', style: '.hm-video { visibility: hidden }' })
  await pinch(page)
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await expect(draft(page)).toHaveValue(changed)
})

test('a pinch away from the options keeps the preview', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  await turnOptions(page, 'left')
  await expect(mark(page)).toHaveText('totally')
  await pointAwayFromOptions(page)
  await expect(mark(page)).toHaveText('totally')
  await expect(button(page, 'totally')).toHaveAttribute('aria-pressed', 'true')

  await pinch(page)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(draft(page)).toHaveValue(SCRIPT.replace('basically', 'totally'))
})

test('a held thumbs down discards the preview and does nothing while browsing', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Leave')).toHaveCount(0)
  await turnOptions(page, 'left')
  await expect(mark(page)).toHaveText('totally')
  const t = await page.evaluate(() => performance.now())
  const hand = makeHand({ shape: 'thumbsDown', cy: 0.5 })
  await sendFrames(page, Array.from({ length: 18 }, (_, frame) => ({ t: t + frame * 33, hands: [hand] })))
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(page.locator('.hm-strip')).toHaveCount(0)
  await expect(draft(page)).toHaveValue(SCRIPT)

  await thumbsDown(page)
  await expect(label(page)).toHaveText('Browsing words')
  await expect(draft(page)).toHaveValue(SCRIPT)
})

test('a pinch that began before the options showed keeps nothing', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  const downAt = await page.evaluate(() => performance.now())
  await openWordOptions(page)
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  await sendHand(page, { type: 'pinchTap', downAt, pointing: true })
  await expect(page.locator('.hm-strip')).toBeVisible()
})

test('after a failure the hand can press either button, try again anywhere, or leave with a thumbs down', async ({ page }) => {
  let calls = 0
  await page.route('**/api/words', route => ++calls < 5
    ? route.fulfill({ status: 502, json: { error: 'down' } })
    : route.fulfill({ json: { alternatives: WORD_OPTIONS } }))
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  const card = page.getByRole('alert')
  await expect(card).toContainText('Claude Code couldn’t write usable versions. Try again. Your text is unchanged.')
  await expect(page.locator('.hm-legend > div > span')).toHaveText(['Pinch to try again', 'Thumbs down to leave'])
  await expectClearText(page)
  await page.screenshot({ path: 'test-results/shots/failure-card.png', style: '.hm-video { visibility: hidden }' })
  await thumbsDown(page)
  await expect(card).toHaveCount(0)
  await expect(draft(page)).toHaveValue(SCRIPT)
  expect(calls).toBe(1)

  await openWordOptions(page)
  const exit = card.getByRole('button', { name: 'Leave' })
  await pointAt(page, exit)
  await expect(exit).toHaveAttribute('data-picked', '')
  await pinch(page)
  await expect(card).toHaveCount(0)
  expect(calls).toBe(2)

  await openWordOptions(page)
  const retry = card.getByRole('button', { name: 'Try again' })
  await pointAt(page, retry)
  await expect(retry).toHaveAttribute('data-picked', '')
  await pinch(page)
  await expect.poll(() => calls).toBe(4)
  await expect(card).toBeVisible()
  await pointAwayFromOptions(page)
  await pinch(page)
  await expect(button(page, 'practically')).toBeVisible()
  expect(calls).toBe(5)
})

test('each failure says what to do about it', async ({ page }) => {
  const calls: string[] = []
  let problem = 'signIn'
  await page.route('**/api/*', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/settings' || path === '/api/claude-fast') return route.fulfill({ json: {} })
    calls.push(path)
    return route.fulfill({ status: 502, json: { error: 'no', problem } })
  })
  await openHands(page, SCRIPT)
  const card = page.getByRole('alert')
  const expected = {
    signIn: 'Claude Code needs you to sign in. Run claude auth login in a terminal, then try again.',
    cliMissing: 'Pinchword couldn’t find Claude Code. Install it, or pick Codex in Settings.',
    limit: 'You’ve reached your Claude Code usage limit. Try again after it resets, or pick Codex in Settings.',
    failed: 'Claude Code couldn’t write usable versions. Try again. Your text is unchanged.',
  }
  for (const [name, text] of Object.entries(expected)) {
    problem = name
    await openWordOptions(page)
    await expect(card).toContainText(text)
    const get = card.getByRole('button', { name: 'Get Claude Code' })
    await expect(get).toHaveCount(name === 'cliMissing' ? 1 : 0)
    if (name === 'cliMissing') expect(await installPageFrom(page, () => get.click())).toBe(INSTALL_PAGES.claude)
    await page.screenshot({ path: `test-results/shots/problem-${name}.png`, style: '.hm-video { visibility: hidden }' })
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
  }

  // Asking for a paragraph again by itself only helps with a bad reply, so one request per side here.
  problem = 'limit'
  calls.length = 0
  await holdShape(page, 'four')
  await pointAt(page, page.locator('[data-unit="paragraph"]').first())
  await pinch(page)
  await expect(card).toContainText(expected.limit)
  expect(calls).toEqual(['/api/variants', '/api/variants'])

  // The message keeps naming the CLI that failed after the other one is picked, and trying again uses the new one.
  await button(page, 'Settings').click()
  const panel = page.getByRole('dialog', { name: 'Model settings' })
  await panel.getByRole('radio', { name: 'Codex' }).click()
  await panel.getByRole('button', { name: 'Done' }).click()
  await expect(card).toContainText(expected.limit)
  problem = 'signIn'
  await card.getByRole('button', { name: 'Try again' }).click()
  await expect(card).toContainText('Codex needs you to sign in. Run codex login in a terminal, then try again.')
})

test('a pinch on another label shows that version and a second pinch keeps it', async ({ page }) => {
  await stubTones(page)
  await openHands(page, SCRIPT)
  await openToneOptions(page)
  await expect(button(page, 'Original')).toHaveAttribute('aria-pressed', 'true')
  await turnOptions(page, 'right')
  const colder = button(page, 'Colder')
  await pointAt(page, colder)
  await expect(colder).toHaveAttribute('data-picked', '')
  await expect(button(page, 'Warm')).toHaveAttribute('aria-pressed', 'true')
  await pinch(page)
  await expect(colder).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.hm-strip')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/label-hand.png', style: '.hm-video { visibility: hidden }' })
  await pinch(page)
  await expect(page.locator('.hm-strip')).toHaveCount(0)
  await expect(sentence(page, TONE_OPTIONS[0]!.text)).toBeVisible()
})

test('lowering the hand holds the preview and a pinch keeps it', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  const alternative = button(page, 'totally')
  await expect(alternative).toBeVisible()
  await turnOptions(page, 'left')
  await expect(mark(page)).toHaveText('totally')
  await sendPoint(page, { type: 'lost' })
  await expect(alternative).toHaveAttribute('aria-pressed', 'true')
  await expect(mark(page)).toHaveText('totally')
  await expect(page.locator('.hm-pointer')).toBeHidden()

  await pinch(page)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(draft(page)).toHaveValue(SCRIPT.replace('basically', 'totally'))
})

test('every word and tone option works by mouse', async ({ page }) => {
  await stubWords(page)
  await stubTones(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await button(page, 'basically').click()
  await expect(word(page, 'basically')).toBeVisible()
  for (const alternative of WORD_OPTIONS) {
    await openWordOptions(page)
    await button(page, alternative).click()
    await expect(draft(page)).toHaveValue(SCRIPT.replace('basically', alternative))
    await draft(page).fill(SCRIPT)
  }
  await holdShape(page, 'two')
  for (const [index, tone] of ['Colder', 'Cold', 'Warm', 'Warmer'].entries()) {
    await openToneOptions(page)
    await button(page, tone).click()
    await expect(sentence(page, TONE_OPTIONS[index]!.text)).toBeVisible()
    await draft(page).fill(SCRIPT)
  }
  await openToneOptions(page)
  await button(page, 'Original').click()
  await expect(sentence(page, 'Everyone I knew')).toBeVisible()
})

test('mouse hover previews a length option and clicking chooses it', async ({ page }) => {
  await stubLengths(page)
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  const original = lengthOption(page, 'Original', ORIGINAL_PARAGRAPH)
  const shorter = lengthOption(page, 'Shorter', SHORTER[2]!)
  await shorter.hover()
  await expect(shorter).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(10, 120)
  await expect(original).toHaveAttribute('aria-pressed', 'true')
  await original.click()
  await expect(draft(page)).toHaveValue(SCRIPT)

  await openLengthOptions(page)
  await shorter.click()
  await expect(draft(page)).toHaveValue(SCRIPT.replace(ORIGINAL_PARAGRAPH, SHORTER[2]!))
})

test('failed length options accept mouse actions', async ({ page }) => {
  const calls = { shorter: 0, longer: 0 }
  await page.route('**/api/variants', route => {
    const { direction } = route.request().postDataJSON() as { direction: keyof typeof calls }
    if (++calls[direction] <= 2) return route.fulfill({ status: 502, json: { error: 'down' } })
    const texts = direction === 'shorter' ? SHORTER : LONGER
    return route.fulfill({ json: { variants: texts.map((text, index) => ({ text, stop: index + 1 })) } })
  })
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  const card = page.getByRole('alert')
  await card.getByRole('button', { name: 'Try again' }).click()
  await expect(lengthOption(page, 'Original', ORIGINAL_PARAGRAPH)).toBeVisible()
  expect(calls).toEqual({ shorter: 3, longer: 3 })
  await page.keyboard.press('Escape')

  await page.route('**/api/variants', route => route.fulfill({ status: 502, json: { error: 'down' } }))
  await openLengthOptions(page)
  await card.getByRole('button', { name: 'Leave' }).click()
  await expect(draft(page)).toHaveValue(SCRIPT)
})
