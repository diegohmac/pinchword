import { expect, test, type Page } from '@playwright/test'
import type { HandFrame } from '../src/camera/gestures.ts'
import { LEVEL_HOLD_MS } from '../src/hands/level.ts'
import { NUDGE_STEP } from '../src/hands/knob.ts'
import { wordCount } from '../src/lib/doc.ts'
import { RELEASE_MS } from '../src/hands/targets.ts'
import { POINTER_BOX } from '../src/hands/pointer.ts'
import { makeHand } from '../src/hands/testHands.ts'
import { LENGTH_KEEP_LOOKBACK_MS } from '../src/hands/focus.ts'
import { holdShape, pointAt, openHands, closeHand, previewOption, sendFrames, sendPoint, sendHand, grabKnob, KNOB_LEGEND, targetPoint } from './browseFixture.ts'

const SCRIPT = [
  'I used to replace my phone every single year. Everyone I knew was doing it, and the ads made the old one look basically broken.',
  'Last year I added it all up. Four thousand dollars in five years.',
  'Even a new battery would have been cheaper.',
].join('\n\n')
const LONG_SCRIPT = Array.from({ length: 28 }, (_, i) =>
  `Paragraph ${i + 1} has enough words to fill several lines. There is more to read below.`,
).join('\n\n')

const paragraph = (page: Page, phrase: string) => page.locator('[data-unit="paragraph"]').filter({ hasText: phrase })
const sentence = (page: Page, phrase: string) => page.locator('[data-unit="sentence"]').filter({ hasText: phrase })
const word = (page: Page, phrase: string) => page.locator('[data-unit="word"]').and(page.getByText(phrase, { exact: true }))
const currentLevel = (page: Page) => page.locator('.hm-levels [aria-current="step"]')
const glow = (page: Page) => page.locator('.hm-glow')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const mark = (page: Page) => page.locator('.hm-mark')
const label = (page: Page) => page.locator('.hm-label')

const WORD_OPTIONS = ['practically', 'pretty much', 'nearly', 'kind of', 'all but', 'totally']
const TONE_OPTIONS = [
  { step: -2, text: 'It was a widespread habit.' },
  { step: -1, text: 'Most people I knew did it.' },
  { step: 1, text: 'Honestly, everyone I knew did it, and those ads made my old phone feel broken.' },
  { step: 2, text: 'Everyone I loved was doing it, and the ads made my poor old phone feel broken.' },
]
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

async function openWordOptions(page: Page, original = 'basically') {
  if (await currentLevel(page).textContent() !== 'Words') await holdShape(page, 'one')
  await pointAt(page, word(page, original))
  await closeHand(page)
}

async function openToneOptions(page: Page, phrase = 'Everyone I knew') {
  if (await currentLevel(page).textContent() !== 'Sentences') await holdShape(page, 'two')
  await pointAt(page, sentence(page, phrase))
  await closeHand(page)
}

async function openLengthOptions(page: Page, phrase = 'Last year') {
  await pointAt(page, paragraph(page, phrase))
  await closeHand(page)
}

async function pointAwayFromOptions(page: Page) {
  const away = { x: 10, y: 120, shape: 'one' } as const
  await sendPoint(page, away)
  await page.waitForTimeout(RELEASE_MS + 10)
  await sendPoint(page, away)
}

const needleAngle = (page: Page) =>
  page.locator('.hm-knob-needle').evaluate((node: SVGGElement) => node.transform.baseVal.getItem(0).angle)

test('finger counts change the glow throughout the script at the same text size', async ({ page }) => {
  await openHands(page, SCRIPT)
  const legend = page.locator('.hm-legend')
  const lit = legend.locator('.now')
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

  await expect(legend).toHaveText('☝️ Words · ✌️ Sentences · 🖐 Paragraphs · ✊ Close to open · 🤏↕ Drag to scroll')
  await expect(lit).toHaveText('🖐 Paragraphs ·')
  await pointAt(page, paragraph(page, 'Last year'))
  await expect(glow(page)).toHaveText(/^Last year/)

  await holdShape(page, 'two')
  await expect(currentLevel(page)).toHaveText('Sentences')
  await expect(lit).toHaveText('✌️ Sentences ·')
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
  await expect(lit).toHaveText('☝️ Words ·')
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
  await expect(lit).toHaveText('🖐 Paragraphs ·')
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

test('a pinch resets the hold even as finger counts flicker', async ({ page }) => {
  await openHands(page, SCRIPT)
  const first = paragraph(page, 'I used to replace')
  await pointAt(page, first)
  const point = await targetPoint(first)
  await sendPoint(page, { ...point, shape: 'two' })
  const downAt = await page.evaluate(() => performance.now())
  await sendHand(page, { ...point, type: 'pinchDown', downAt })
  await sendPoint(page, { ...point, shape: 'one', pinching: true })
  await sendPoint(page, { ...point, shape: 'two', pinching: true })
  await page.waitForTimeout(LEVEL_HOLD_MS)
  await sendPoint(page, { ...point, shape: 'two', pinching: true })
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await sendHand(page, { type: 'pinchEnd', downAt })

  await sendPoint(page, { ...point, shape: 'two' })
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await page.waitForTimeout(LEVEL_HOLD_MS)
  await sendPoint(page, { ...point, shape: 'two' })
  await expect(currentLevel(page)).toHaveText('Sentences')
})

test('dragging a pinch moves the text with the hand', async ({ page }) => {
  const edits: string[] = []
  page.on('request', request => {
    if (/^\/api\/(variants|tone|words)$/.test(new URL(request.url()).pathname)) edits.push(request.url())
  })
  await openHands(page, LONG_SCRIPT)
  const text = page.locator('.hm-text')
  const scrollTop = () => text.evaluate(el => el.scrollTop)
  const edge = { x: 150, y: 899 }
  await sendPoint(page, edge)
  await page.waitForTimeout(650)
  await sendPoint(page, edge)
  expect(await scrollTop()).toBe(0)

  const first = paragraph(page, 'Paragraph 1 has')
  const next = paragraph(page, 'Paragraph 5 has')
  await pointAt(page, first)
  await expect(glow(page)).toHaveText(/^Paragraph 1 /)
  const t = await page.evaluate(() => performance.now())
  const hand = (cy: number, pinchRatio: number) => makeHand({ shape: 'pinch', cy, pinchRatio })
  await sendFrames(page, [
    { t, hands: [hand(0.65, 0.1)] },
    { t: t + 20, hands: [hand(0.6, 0.1)] },
    { t: t + 40, hands: [hand(0.5, 0.1)] },
  ])
  expect(await scrollTop()).toBe(180)
  await expect(glow(page)).toHaveText(/^Paragraph 1 /)
  await sendFrames(page, [{ t: t + 60, hands: [hand(0.55, 0.1)] }])
  expect(await scrollTop()).toBe(90)
  await sendFrames(page, [{ t: t + 80, hands: [hand(0.55, 0.5)] }])
  await expect(label(page)).toHaveText('Browsing paragraphs')
  expect(edits).toEqual([])

  await pointAt(page, next)
  await expect(glow(page)).toHaveText(/^Paragraph 5 /)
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
  await closeHand(page)
  await expect(glow(page)).toHaveText(/^I used to replace/)
  await expect(label(page)).toHaveText('Browsing paragraphs')

  await pointAt(page, second)
  await expect(pointer).toBeVisible()
  await expect(glow(page)).toHaveText(/^Last year/)
  expect([...hosts]).toEqual([new URL(page.url()).host])
})

test('only the pointing hand fills the ring, and its fist acts on the frozen glow', async ({ page }) => {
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
  const { x, y } = await targetPoint(original)
  const { width, height } = page.viewportSize()!
  const tip = makeHand({ cx: 0, cy: 0 }).landmarks[8]!
  const cx = POINTER_BOX.left + x / width * POINTER_BOX.width - tip.x
  const cy = POINTER_BOX.top + y / height * POINTER_BOX.height - tip.y
  const other = (shape: 'one' | 'pinch' | 'fist') => makeHand({ shape, handedness: 'Right', cx: 0.75 })
  const t = await page.evaluate(() => performance.now())
  const owner = makeHand({ cx, cy })

  await sendFrames(page, [
    { t, hands: [owner] },
    { t: t + 20, hands: [other('pinch'), owner] },
    { t: t + 40, hands: [owner, other('pinch')] },
  ])
  await expect(pointer).toHaveAttribute('aria-hidden', 'true')
  await expect(pointer).toHaveCSS('width', '18px')
  expect(requested).toEqual([])

  await sendFrames(page, [{ t: t + 50, hands: [owner, other('one')] }])
  const pinch = makeHand({ shape: 'pinch', cx, cy })
  await sendFrames(page, [{ t: t + 60, hands: [pinch] }, { t: t + 80, hands: [pinch] }])
  await expect(pointer).toHaveClass('hm-pointer filled')
  await expect(pointer).toHaveCSS('width', '12px')
  await sendFrames(page, [{ t: t + 140, hands: [owner] }])
  await expect(pointer).toHaveClass('hm-pointer')
  await expect(label(page)).toHaveText('Browsing words')
  expect(requested).toEqual([])

  // Give the fingertip filter time to settle after reopening the pointing hand.
  await sendFrames(page, Array.from({ length: 16 }, (_, i) => ({ t: t + 170 + i * 33, hands: [owner] })))
  await expect(glow(page)).toHaveText('basically')

  await sendFrames(page, [
    { t: t + 700, hands: [owner, other('fist')] },
    { t: t + 1000, hands: [other('fist'), owner] },
  ])
  await expect(pointer).toHaveCSS('width', '18px')
  await expect(glow(page)).toHaveText('basically')
  expect(requested).toEqual([])

  const movedFist = makeHand({ shape: 'fist', cx: 0.48, cy: 0.5 })
  await sendFrames(page, [{ t: t + 1020, hands: [movedFist] }])
  await expect(pointer).toHaveClass('hm-pointer filled')
  await expect(glow(page)).toHaveText('basically')
  await expect(label(page)).toHaveText('Browsing words')
  await sendFrames(page, [{ t: t + 1320, hands: [movedFist] }])
  await expect(button(page, 'basically')).toHaveAttribute('aria-pressed', 'true')
  expect(requested).toMatchObject([{ word: 'basically' }])
})

test('word options preview after a dwell and an unclear shape freezes which option the fist keeps', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await expect(page.locator('.hm-knob-option')).toHaveCount(7)
  await expect(mark(page)).toHaveText('basically')
  await previewOption(button(page, 'practically'))
  await expect(mark(page)).toHaveText('practically')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-90)
  await expect(button(page, 'practically')).toHaveAttribute('aria-pressed', 'true')
  await pointAwayFromOptions(page)
  await expect(mark(page)).toHaveText('basically')

  await previewOption(button(page, 'pretty much'))
  await expect(mark(page)).toHaveText('pretty much')
  const downAt = await page.evaluate(() => performance.now())
  await sendHand(page, { type: 'pinchTap', downAt, x: 0.5, y: 0.5 })
  await expect(mark(page)).toHaveText('pretty much')
  const moved = { ...await targetPoint(button(page, 'nearly')), shape: null, closed: true } as const
  await sendPoint(page, moved)
  await page.waitForTimeout(300)
  await sendPoint(page, moved)
  await expect(mark(page)).toHaveText('pretty much')
  await closeHand(page)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(page.locator('.hm-text')).toContainText('look pretty much broken')
})

test('a pinched word knob turns one option per small nudge, stops both ways and carries on after release', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await expect(page.locator('.hm-knob-label')).toHaveText([
    'practically', 'pretty much', 'nearly', 'basically', 'kind of', 'all but', 'totally',
  ])
  await expect(page.locator('.hm-knob-caption')).toHaveText('ORIGINAL')
  await expect(page.locator('.hm-legend')).toHaveText(KNOB_LEGEND)
  const lit = page.locator('.hm-legend .now')
  await expect(lit).toHaveCount(0)

  const turn = await grabKnob(page)
  await expect(lit).toHaveText('🤏⟳ Grab and turn the knob ·')
  await turn.nudge(1.8)
  await expect(mark(page)).toHaveText('all but')
  await expect(button(page, 'all but').locator('.hm-knob-label')).toHaveCSS('background-color', 'rgb(246, 226, 122)')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(54)
  await page.screenshot({ path: 'test-results/shots/word-knob-mid-turn.png', style: '.hm-video { visibility: hidden }' })

  const ticks = page.locator('.hm-knob-tick')
  await ticks.evaluateAll(nodes => {
    for (const tick of nodes as SVGElement[]) {
      const animate = tick.animate.bind(tick)
      tick.animate = (...args) => {
        tick.dataset.shakes = String(Number(tick.dataset.shakes ?? 0) + 1)
        return animate(...args)
      }
    }
  })
  await turn.nudge(4)
  await expect(mark(page)).toHaveText('totally')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(90)
  await expect(ticks.last()).toHaveAttribute('data-shakes', '1')
  await turn.nudge(4.5)
  await expect(ticks.last()).toHaveAttribute('data-shakes', '1')
  await turn.nudge(0.5)
  await expect(mark(page)).toHaveText('nearly')
  await turn.nudge(-4)
  await expect(mark(page)).toHaveText('practically')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-90)
  await expect(ticks.first()).toHaveAttribute('data-shakes', '1')
  await turn.release()
  await expect(lit).toHaveCount(0)

  const again = await grabKnob(page)
  await again.nudge(0.8)
  await expect(mark(page)).toHaveText('pretty much')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-66)
  await again.release()
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-60)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const still = await grabKnob(page)
  await still.nudge(-1.5)
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-90)
  await expect(ticks.first()).toHaveAttribute('data-shakes', '1')
  await still.nudge(-0.5)
  await still.release()
  await closeHand(page)
  await expect(page.locator('.hm-browse')).toContainText('look pretty much broken')
})

test('grabbing clears the pointed word so closing keeps the turned selection', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await previewOption(button(page, 'pretty much'))
  await expect(mark(page)).toHaveText('pretty much')
  await expect(button(page, 'pretty much')).toHaveAttribute('data-picked', 'true')

  const turn = await grabKnob(page)
  await turn.nudge(2)
  await expect(mark(page)).toHaveText('basically')
  await turn.nudge(3)
  await expect(mark(page)).toHaveText('kind of')
  await expect(page.locator('.hm-knob-option[data-picked]')).toHaveCount(0)
  await turn.release()
  await closeHand(page)
  await expect(page.locator('.hm-browse')).toContainText('look kind of broken')
})

test('tone stops preview by their labels and a fist keeps at sentence level', async ({ page }) => {
  await stubTones(page)
  await openHands(page, SCRIPT)
  await openToneOptions(page)
  await expect(page.locator('.hm-knob-option')).toHaveText(['Colder', 'Cold', 'Original', 'Warm', 'Warmer'])
  await expect(page.locator('.hm-legend')).toHaveText(KNOB_LEGEND)
  await previewOption(button(page, 'Warm').locator('.hm-knob-label'))
  await expect(label(page)).toHaveText('Sentence tone Warm')
  await expect(page.locator('.hm-focus-sentence')).toHaveText(TONE_OPTIONS[2]!.text)
  await closeHand(page)
  await expect(currentLevel(page)).toHaveText('Sentences')
  await expect(sentence(page, 'Honestly, everyone I knew did it')).toBeVisible()
})

test('tracked pinch nudges turn the tone knob and highlight changed words', async ({ page }) => {
  await stubTones(page)
  await openHands(page, SCRIPT)
  await openToneOptions(page)
  await expect(page.locator('.hm-legend')).toHaveText(KNOB_LEGEND)
  const { width, height } = page.viewportSize()!
  const tip = makeHand({ shape: 'pinch', cx: 0, cy: 0, scale: 0.06 }).landmarks[8]!
  let t = await page.evaluate(() => performance.now())
  const frames = (steps: number, pinch: boolean, count: number) => {
    const point = { x: width / 2 + steps * NUDGE_STEP * width, y: height * 0.6 }
    const hand = makeHand({
      shape: 'pinch', scale: 0.06, pinchRatio: pinch ? 0.1 : 0.5,
      cx: POINTER_BOX.left + point.x / width * POINTER_BOX.width - tip.x,
      cy: POINTER_BOX.top + point.y / height * POINTER_BOX.height - tip.y,
    })
    return sendFrames(page, Array.from({ length: count }, () => ({ t: t += 33, hands: [hand] })))
  }

  await frames(0, true, 1)
  await expect(page.locator('.hm-knob')).not.toHaveAttribute('data-grabbed')
  await frames(0, true, 1)
  await expect(page.locator('.hm-knob')).toHaveAttribute('data-grabbed', 'true')
  await frames(-2.5, true, 24)
  await expect(label(page)).toHaveText('Sentence tone Colder')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-90)
  await frames(-0.5, true, 24)
  await expect(label(page)).toHaveText('Sentence tone Original')
  await frames(0.5, true, 24)
  await expect(label(page)).toHaveText('Sentence tone Warm')
  await expect(page.locator('.hm-focus-sentence')).toHaveText(TONE_OPTIONS[2]!.text)
  await expect(page.locator('.hm-tone-changed').first()).toHaveCSS('text-decoration-line', 'underline')
  await expect(page.locator('.hm-knob-fill')).not.toHaveAttribute('d', '')
  await page.screenshot({ path: 'test-results/shots/tone-knob-mid-turn.png', style: '.hm-video { visibility: hidden }' })
  await frames(2.5, true, 24)
  await expect(label(page)).toHaveText('Sentence tone Warmer')
  await frames(2.5, false, 1)
  await expect(page.locator('.hm-legend .now')).toHaveCount(0)
  await expect.poll(() => needleAngle(page)).toBeCloseTo(90)
})

test('the length knob shows word counts and a fist from the other hand keeps the turned version', async ({ page }) => {
  await stubLengths(page)
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  await expect(page.locator('.hm-legend')).toHaveText(KNOB_LEGEND)
  const clock = (text: string) => `${wordCount(text)} words`
  await expect(page.locator('.hm-knob-option')).toHaveText([
    ...SHORTER.slice().reverse().map(clock), `${clock('Last year I added it all up. Four thousand dollars in five years.')} Original`,
    ...LONGER.map(clock),
  ])

  const turn = await grabKnob(page)
  await turn.nudge(4)
  await expect(label(page)).toHaveText('Paragraph length Longer, 3 of 3')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(90)
  await turn.nudge(-3)
  await expect(label(page)).toHaveText('Paragraph length Shorter, 3 of 3')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-90)
  await turn.nudge(-2)
  await expect(label(page)).toHaveText('Paragraph length Shorter, 2 of 3')
  await expect(page.locator('.hm-focus-paragraph > p')).toHaveText(SHORTER[1]!)
  await expect(page.locator('.hm-legend .now')).toHaveText('🤏⟳ Grab and turn the knob ·')
  await page.screenshot({ path: 'test-results/shots/length-knob-mid-turn.png', style: '.hm-video { visibility: hidden }' })
  await turn.release()
  await expect(page.locator('.hm-legend .now')).toHaveCount(0)
  await page.waitForTimeout(LENGTH_KEEP_LOOKBACK_MS)
  await closeHand(page, false)
  await expect(paragraph(page, SHORTER[1]!)).toBeVisible()
})

test('pointing at a length label turns the knob and closing keeps that option', async ({ page }) => {
  await stubLengths(page)
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  await previewOption(page.locator('.hm-knob-option').nth(1))
  await expect(label(page)).toHaveText('Paragraph length Shorter, 2 of 3')
  await expect.poll(() => needleAngle(page)).toBeCloseTo(-60)
  await closeHand(page)
  await expect(paragraph(page, SHORTER[1]!)).toBeVisible()
})

test('either fist keeps the length from before closing, even with Keep pointed', async ({ page }) => {
  await stubLengths(page)
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  await expect(button(page, 'Keep')).toBeVisible()
  const turn = await grabKnob(page)
  await turn.nudge(-2)
  await turn.release()
  await expect(label(page)).toHaveText('Paragraph length Shorter, 2 of 3')
  await page.waitForTimeout(LENGTH_KEEP_LOOKBACK_MS)
  const again = await grabKnob(page)
  await again.nudge(5)
  const closedAt = await page.evaluate(() => performance.now())
  await again.release()
  await expect(label(page)).toHaveText('Paragraph length Longer, 3 of 3')
  await pointAt(page, button(page, 'Keep'))
  await expect(button(page, 'Keep')).toHaveAttribute('data-picked', 'true')
  await sendHand(page, { type: 'fist', closedAt, pointing: false })
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await expect(paragraph(page, SHORTER[1]!)).toBeVisible()
})

test('a second hand freezes the pointed Leave target and can close to activate it', async ({ page }) => {
  await stubLengths(page)
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  const keep = button(page, 'Keep')
  const leave = button(page, 'Leave without keeping')
  await pointAt(page, leave)
  await expect(leave).toHaveAttribute('data-picked', 'true')

  const { x, y } = await targetPoint(keep)
  const { width, height } = page.viewportSize()!
  const tip = makeHand({ cx: 0, cy: 0, handedness: 'Right' }).landmarks[8]!
  const cx = POINTER_BOX.left + x / width * POINTER_BOX.width - tip.x
  const cy = POINTER_BOX.top + y / height * POINTER_BOX.height - tip.y
  const owner = makeHand({ cx, cy, handedness: 'Right' })
  const other = (shape: 'flat' | 'fist', x: number) => makeHand({ shape, cx: x, cy })
  let t = await page.evaluate(() => performance.now())
  const frames = (hand: HandFrame['hands'][number], count: number) =>
    sendFrames(page, Array.from({ length: count }, () => ({ t: t += 33, hands: [owner, hand] })))

  await frames(other('flat', cx - 0.35), 4)
  await frames(other('flat', cx - 0.24), 10)
  await expect(label(page)).toHaveText('Paragraph length Original')
  await expect(leave).toHaveAttribute('data-picked', 'true')
  await expect(keep).not.toHaveAttribute('data-picked')
  await frames(other('fist', cx - 0.24), 11)
  await expect(currentLevel(page)).toHaveText('Paragraphs')
  await expect(paragraph(page, 'Last year I added it all up.')).toBeVisible()
})

test('a fist on the original or without a pick when the original shows leaves', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await expect(button(page, 'basically')).toBeVisible()
  await previewOption(button(page, 'pretty much'))
  await expect(mark(page)).toHaveText('pretty much')
  await pointAwayFromOptions(page)
  await expect(mark(page)).toHaveText('basically')
  await closeHand(page)
  await expect(word(page, 'basically')).toBeVisible()

  await openWordOptions(page)
  await expect(button(page, 'basically')).toBeVisible()
  await pointAt(page, button(page, 'basically'))
  await closeHand(page)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(word(page, 'basically')).toBeVisible()
})

test('Leave without keeping and thumbs down discard the preview', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await previewOption(button(page, 'pretty much'))
  await expect(mark(page)).toHaveText('pretty much')
  await pointAt(page, button(page, 'Leave without keeping'))
  await closeHand(page)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(word(page, 'basically')).toBeVisible()

  await openWordOptions(page)
  await previewOption(button(page, 'nearly'))
  await expect(mark(page)).toHaveText('nearly')
  await sendHand(page, { type: 'thumbsDown' })
  await expect(word(page, 'basically')).toBeVisible()
})

test('failed options can retry by pointing and closing', async ({ page }) => {
  let calls = 0
  await page.route('**/api/words', route => ++calls === 1
    ? route.fulfill({ status: 502, json: { error: 'down' } })
    : route.fulfill({ json: { alternatives: WORD_OPTIONS } }))
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await expect(page.getByRole('alert')).toHaveText("Couldn't get versions. Check your connection and try again. Your text is unchanged. Point at Try again and close your hand.")
  await expect(page.locator('.hm-legend')).toHaveText('☝️✊ Point and close · 👎 Leave')
  await pointAt(page, button(page, 'Try again'))
  await closeHand(page)
  await expect(button(page, 'practically')).toBeVisible()
  expect(calls).toBe(2)
})

test('lowering the hand keeps the option preview and clears the confirmation target', async ({ page }) => {
  await stubWords(page)
  await openHands(page, SCRIPT)
  await openWordOptions(page)
  await previewOption(button(page, 'pretty much'))
  await expect(mark(page)).toHaveText('pretty much')
  await sendPoint(page, { type: 'lost' })
  await expect(button(page, 'pretty much')).toHaveAttribute('data-picked', 'true')
  await expect(mark(page)).toHaveText('pretty much')
  await expect(page.locator('.hm-pointer')).toBeHidden()

  await previewOption(button(page, 'totally'))
  await closeHand(page)
  await expect(currentLevel(page)).toHaveText('Words')
  await expect(word(page, 'totally')).toBeVisible()
})

test('every word and tone option and the corner Leave work by mouse', async ({ page }) => {
  await stubWords(page)
  await stubTones(page)
  await openHands(page, SCRIPT)
  const resetScript = async () => {
    await page.getByLabel('Text').fill(SCRIPT)
  }
  await openWordOptions(page)
  await button(page, 'basically').click()
  await expect(word(page, 'basically')).toBeVisible()
  for (const alternative of WORD_OPTIONS) {
    await openWordOptions(page)
    await button(page, alternative).click()
    await expect(page.locator('.hm-browse')).toContainText(`look ${alternative} broken`)
    await resetScript()
  }
  await holdShape(page, 'two')
  await openToneOptions(page)
  await button(page, 'Leave without keeping').click()
  await expect(sentence(page, 'Everyone I knew')).toBeVisible()
  for (const [index, tone] of ['Colder', 'Cold', 'Warm', 'Warmer'].entries()) {
    await openToneOptions(page)
    await button(page, tone).click()
    await expect(sentence(page, TONE_OPTIONS[index]!.text)).toBeVisible()
    await resetScript()
  }
  await openToneOptions(page)
  await button(page, 'Original').click()
  await expect(sentence(page, 'Everyone I knew')).toBeVisible()
})

test('Keep and Leave work by mouse, including Keep on the original', async ({ page }) => {
  await stubLengths(page)
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  await button(page, 'Keep').click()
  await expect(paragraph(page, 'Last year I added it all up.')).toBeVisible()

  await openLengthOptions(page)
  await expect(button(page, 'Keep')).toBeVisible()
  await (await grabKnob(page)).nudge(-3)
  await expect(label(page)).toHaveText('Paragraph length Shorter, 3 of 3')
  await button(page, 'Leave without keeping').click()
  await expect(paragraph(page, 'Last year I added it all up.')).toBeVisible()

  await openLengthOptions(page)
  await expect(button(page, 'Keep')).toBeVisible()
  await (await grabKnob(page)).nudge(-3)
  await expect(label(page)).toHaveText('Paragraph length Shorter, 3 of 3')
  await button(page, 'Keep').click()
  await expect(paragraph(page, SHORTER[2]!)).toBeVisible()
})

test('failed length options accept mouse actions and a fist from either hand', async ({ page }) => {
  const calls = { shorter: 0, longer: 0 }
  await page.route('**/api/variants', route => {
    const { direction } = route.request().postDataJSON() as { direction: keyof typeof calls }
    if (++calls[direction] <= 2) return route.fulfill({ status: 502, json: { error: 'down' } })
    const texts = direction === 'shorter' ? SHORTER : LONGER
    return route.fulfill({ json: { variants: texts.map((text, index) => ({ text, stop: index + 1 })) } })
  })
  await openHands(page, SCRIPT)
  await openLengthOptions(page)
  await expect(button(page, 'Keep')).toHaveCount(0)
  await button(page, 'Try again').click()
  await expect(button(page, 'Keep')).toBeVisible()
  await button(page, 'Leave without keeping').click()
  await expect(paragraph(page, 'Last year I added it all up.')).toBeVisible()
  expect(calls).toEqual({ shorter: 3, longer: 3 })

  calls.shorter = 0
  calls.longer = 0
  await openLengthOptions(page)
  await pointAt(page, button(page, 'Try again'))
  await closeHand(page, false)
  await expect(button(page, 'Keep')).toBeVisible()
  await closeHand(page, false)
  await expect(paragraph(page, 'Last year I added it all up.')).toBeVisible()
  expect(calls).toEqual({ shorter: 3, longer: 3 })

  await page.route('**/api/variants', route => route.fulfill({ status: 502, json: { error: 'down' } }))
  await openLengthOptions(page)
  await expect(button(page, 'Try again')).toBeVisible()
  await pointAt(page, button(page, 'Leave without keeping'))
  await closeHand(page)
  await expect(paragraph(page, 'Last year I added it all up.')).toBeVisible()
})
