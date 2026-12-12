import { expect, type Locator, type Page } from '@playwright/test'
import type { HandFrame } from '../src/camera/gestures.ts'
import type { DevPointEvent } from '../src/hands/devHooks.ts'
import { TURN_STEP } from '../src/hands/dial.ts'
import { LEVEL_HOLD_MS } from '../src/hands/level.ts'
import { knuckles, POINTER_BOX } from '../src/hands/pointer.ts'
import type { HandsEvent } from '../src/hands/recognizer.ts'
import type { LevelShape } from '../src/hands/shapes.ts'
import { RELEASE_MS, SWITCH_DWELL_MS } from '../src/hands/targets.ts'
import { makeHand, turned } from '../src/hands/testHands.ts'

type PointWindow = typeof window & { __pointEvent: (ev: DevPointEvent) => void }

export async function openHands(page: Page, script: string) {
  await page.goto('/')
  await page.getByLabel('Text').fill(script)
  await expect(page.getByText('Edit with your hands')).toBeVisible()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
}

export const sendHand = (page: Page, event: HandsEvent) =>
  page.evaluate(ev => (window as unknown as { __handsEvent: (ev: unknown) => void }).__handsEvent(ev), event)

export const sendFrames = (page: Page, frames: HandFrame[]) =>
  page.evaluate(inputs => (window as unknown as { __handsFrames: (frames: HandFrame[]) => void }).__handsFrames(inputs), frames)

export const sendPoint = (page: Page, event: DevPointEvent) =>
  page.evaluate(ev => (window as PointWindow).__pointEvent(ev), event)

/** Aim at a line, since the center of wrapped text can fall outside it. */
export async function targetPoint(target: Locator) {
  return target.evaluate(el => {
    const rects = el.getClientRects()
    const line = rects[Math.floor(rects.length / 2)]!
    return { x: (line.left + line.right) / 2, y: (line.top + line.bottom) / 2 }
  })
}

export async function pointAt(page: Page, target: Locator) {
  const point = await targetPoint(target)
  const unit = await target.getAttribute('data-unit')
  const shape = unit === 'paragraph' ? 'four' : unit === 'sentence' ? 'two' : 'one'
  const event = { ...point, shape } as const
  await sendPoint(page, event)
  await page.waitForTimeout(SWITCH_DWELL_MS + 10)
  await sendPoint(page, event)
}

// Frames are sent faster than they would happen, so each page keeps its own clock that never goes back.
const clocks = new WeakMap<Page, number>()

/** Low enough to keep the ring clear of the options. */
const AWAY = { cx: 0.55, cy: 0.75 }

/** Where a hand has to be for its ring to land on the target. */
export async function handOver(page: Page, target: Locator): Promise<typeof AWAY> {
  const { x, y } = await targetPoint(target)
  const { width, height } = page.viewportSize()!
  const base = knuckles(makeHand({ cx: 0, cy: 0 }))!
  return { cx: POINTER_BOX.left + x / width * POINTER_BOX.width - base.x, cy: POINTER_BOX.top + y / height * POINTER_BOX.height - base.y }
}

/** Moves a tracked hand to a shape and an angle in degrees. */
export async function moveHand(page: Page, shape: 'flat' | 'two' | 'grab' | 'pinchTwo' | 'pinchFour', from: number, to = from, place = AWAY) {
  const FRAMES = 12
  let t = Math.max(await page.evaluate(() => performance.now()), clocks.get(page) ?? 0)
  const hand = makeHand({ shape, ...place })
  await sendFrames(page, Array.from({ length: FRAMES }, (_, i) => (
    { t: t += 33, hands: [turned(hand, from + (to - from) * (i + 1) / FRAMES)] }
  )))
  clocks.set(page, t)
}

/** Grabs the dial, turns it by that many options, lets go and brings the open hand back. */
export async function turnOptions(page: Page, direction: 'left' | 'right', options = 1) {
  const angle = (direction === 'left' ? -1 : 1) * (options * TURN_STEP + 4)
  await moveHand(page, 'flat', 0)
  await moveHand(page, 'grab', 0)
  await moveHand(page, 'grab', 0, angle)
  await moveHand(page, 'flat', angle)
  await moveHand(page, 'flat', angle, 0)
}

export async function pointAwayFromOptions(page: Page) {
  const away = { x: 10, y: 120, shape: 'one' } as const
  await sendPoint(page, away)
  await page.waitForTimeout(RELEASE_MS)
  await sendPoint(page, away)
}

export async function holdShape(page: Page, shape: NonNullable<LevelShape>, target?: Locator) {
  const point = target ? await targetPoint(target) : { x: 10, y: 120 }
  await sendPoint(page, { ...point, shape })
  await page.waitForTimeout(LEVEL_HOLD_MS)
  await sendPoint(page, { ...point, shape })
}

/** A quick pinch from the pointing hand: the only click. */
export async function pinch(page: Page, pointing = true) {
  const downAt = await page.evaluate(() => performance.now())
  await sendHand(page, { type: 'pinchTap', downAt, pointing })
}

/** A held thumbs down: the only way out by hand. */
export const thumbsDown = (page: Page) => sendHand(page, { type: 'thumbsDown' })

export const OPTIONS_LEGEND = [
  'Open your hand fully',
  'Curl your fingers as if holding a knob',
  'Turn your wrist to preview options',
  'Pinch to keep',
  'Thumbs down to leave',
]

/** The address a click opens in a new window. The page itself is never fetched. */
export async function installPageFrom(page: Page, click: () => Promise<void>): Promise<string> {
  await page.context().route(/^https:\/\/(code\.claude\.com|developers\.openai\.com)\//, route => route.fulfill({ body: '' }))
  const opened = page.context().waitForEvent('page')
  await click()
  const tab = await opened
  await tab.waitForLoadState()
  const url = tab.url()
  await tab.close()
  return url
}
