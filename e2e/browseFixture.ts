import { expect, type Locator, type Page } from '@playwright/test'
import type { HandFrame } from '../src/camera/gestures.ts'
import type { DevPointEvent } from '../src/hands/devHooks.ts'
import { NUDGE_STEP } from '../src/hands/knob.ts'
import { LEVEL_HOLD_MS } from '../src/hands/level.ts'
import type { HandsEvent } from '../src/hands/recognizer.ts'
import type { LevelShape } from '../src/hands/shapes.ts'
import { PREVIEW_DWELL_MS, SWITCH_DWELL_MS } from '../src/hands/targets.ts'

export async function openHands(page: Page, script: string) {
  await page.goto('/')
  await page.getByLabel('Script').fill(script)
  await page.getByLabel('Goal').fill('45')
  await page.getByRole('button', { name: 'Start editing' }).click()
  await expect(page.getByText('Edit with your hands')).toBeVisible()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
}

export const sendHand = (page: Page, event: HandsEvent) =>
  page.evaluate(ev => (window as unknown as { __handsEvent: (ev: unknown) => void }).__handsEvent(ev), event)

export const sendFrames = (page: Page, frames: HandFrame[]) =>
  page.evaluate(inputs => (window as unknown as { __handsFrames: (frames: HandFrame[]) => void }).__handsFrames(inputs), frames)

export const sendPoint = (page: Page, event: DevPointEvent) =>
  page.evaluate(ev => (window as unknown as { __pointEvent: (ev: DevPointEvent) => void }).__pointEvent(ev), event)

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

export async function previewOption(target: Locator) {
  const page = target.page()
  await pointAt(page, target)
  await page.waitForTimeout(PREVIEW_DWELL_MS)
  await sendPoint(page, { ...await targetPoint(target), shape: 'one' })
}

export async function holdShape(page: Page, shape: NonNullable<LevelShape>, target?: Locator) {
  const point = target ? await targetPoint(target) : { x: 10, y: 120 }
  await sendPoint(page, { ...point, shape })
  await page.waitForTimeout(LEVEL_HOLD_MS)
  await sendPoint(page, { ...point, shape })
}

export async function closeHand(page: Page, pointing = true) {
  const closedAt = await page.evaluate(() => performance.now())
  await sendHand(page, { type: 'fist', closedAt, pointing })
}

export const KNOB_LEGEND = '🤏⟳ Grab and turn the knob · ✊ Close to keep · 👎 Leave'

/** Pinches anywhere, then nudges sideways by option steps measured from where the pinch began. */
export async function grabKnob(page: Page) {
  const { width, height } = page.viewportSize()!
  const nudge = (steps: number) => sendPoint(page, {
    x: width / 2 + steps * NUDGE_STEP * width, y: height * 0.6, pinching: true,
  })
  await sendHand(page, { type: 'pointingPinchStart' })
  await nudge(0)
  return { nudge, release: () => sendHand(page, { type: 'pointingPinchEnd' }) }
}
