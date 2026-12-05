// Pure rules for the hands mode's focus states: which word an L hand turns the ring to, which
// tone its tilt picks, which length two L hands pick, and what a fist keeps.

/** An angle folded into (-π, π]. */
export const wrapAngle = (a: number) => {
  const w = (((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
  return w === -Math.PI ? Math.PI : w
}

/**
 * The word ring's turn, in items: where it stood when the L appeared, plus one item for every
 * `stepRad` the hand has turned clockwise since (on screen, angles count counterclockwise).
 */
export function dialPos(anchorPos: number, anchorAngle: number, angle: number, stepRad: number): number {
  return anchorPos + wrapAngle(anchorAngle - angle) / stepRad
}

/**
 * The ring item at the top marker for a turn of `pos` items, wrapping around `n` items. It keeps
 * the current item until the turn is 0.6 of an item past it, so a shaky hand can't flicker.
 */
export function dialPick(pos: number, n: number, current: number): number {
  const mod = (k: number) => ((k % n) + n) % n
  const gap = Math.abs(wrapAngle(((pos - current) * 2 * Math.PI) / n)) / ((2 * Math.PI) / n)
  return gap < 0.6 ? mod(current) : mod(Math.round(pos))
}

/** Where item `k` sits on a ring of `n` turned by `pos` items: radians, 0 = right, π/2 = the top marker. */
export const ringAngle = (k: number, n: number, pos: number) => Math.PI / 2 + ((k - pos) * 2 * Math.PI) / n

/**
 * The tone for an L hand's tilt, counted from where the L started: it starts on the tone that was
 * showing (`anchorPos`), and each `stepRad` of tilt to the right is one step warmer, to the left one
 * step colder, within -2..2. `pos` follows the tilt smoothly for the knob; `sel` only moves once the
 * tilt is 0.6 of a step past the current one.
 */
export function toneFromTilt(angle: number, anchorAngle: number, anchorPos: number, current: number, stepRad: number): { pos: number; sel: number } {
  const pos = Math.min(2, Math.max(-2, anchorPos + wrapAngle(anchorAngle - angle) / stepRad)) + 0
  return { pos, sel: Math.abs(pos - current) < 0.6 ? current : Math.round(pos) }
}

/**
 * Where each length stop begins, as the distance between the two index fingertips in hand lengths
 * (wrist to middle knuckle). Between 2.0 and 2.6 is the original, about where hands rest when
 * raised; each step is a quarter of a hand length, so the shortest and longest stay within easy reach.
 */
export const LENGTH_STOPS = { shorter: [2.0, 1.75, 1.5], longer: [2.6, 2.85, 3.1] } as const
const LENGTH_MARGIN = 0.08 // a stop holds until the hands are this far past its edge, against jitter

/** The signed length stop (-3..3, negative is shorter) for a fingertip distance in hand lengths. */
export function lengthSel(hands: number, prev: number, has: { shorter: boolean; longer: boolean }): number {
  const pick = (edges: readonly number[], current: number, past: (edge: number) => boolean, toward: number) => {
    let stop = 0
    edges.forEach((edge, i) => {
      // Moving further out needs the margin; staying on a stop already reached forgives it.
      const k = i + 1
      if (stop === i && past(k <= current ? edge + toward * LENGTH_MARGIN : edge - toward * LENGTH_MARGIN)) stop = k
    })
    return stop
  }
  const shorter = pick(LENGTH_STOPS.shorter, prev < 0 ? -prev : 0, (e) => hands < e, 1)
  if (shorter > 0) return has.shorter ? -shorter : 0
  return has.longer ? pick(LENGTH_STOPS.longer, prev > 0 ? prev : 0, (e) => hands > e, -1) : 0
}

/**
 * What a fist keeps: the selection showing when the hand closed, since closing it moves the
 * fingertip. Null when the choices weren't showing yet at that moment.
 */
export function heldAt<T>(closedAt: number, readyAt: number | null, history: { t: number; value: T }[], current: T): T | null {
  if (readyAt === null || readyAt > closedAt) return null
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i]!
    if (h.t <= closedAt) return h.value
  }
  return current
}

/**
 * Ring radii big enough that no two labels touch at any turn of the ring. Starts from the
 * minimum and grows until they fit; once the ring would be taller than `maxRy` it only widens.
 */
export function ringRadii(sizes: { w: number; h: number }[], minRx: number, minRy: number, maxRy: number, gap = 10) {
  const n = sizes.length
  let rx = minRx
  let ry = Math.min(minRy, maxRy)
  const fits = () => {
    // Sample turns between two items; the layout repeats after that.
    for (let s = 0; s < 8; s++) {
      const pts = sizes.map((z, k) => {
        const a = ringAngle(k, n, s / 8)
        return { x: Math.cos(a) * rx, y: -Math.sin(a) * ry, ...z }
      })
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const p = pts[i]!
          const q = pts[j]!
          if (Math.abs(p.x - q.x) < (p.w + q.w) / 2 + gap && Math.abs(p.y - q.y) < (p.h + q.h) / 2 + gap) return false
        }
    }
    return true
  }
  for (let i = 0; i < 40 && !fits(); i++) {
    rx *= 1.08
    ry = Math.min(maxRy, ry * 1.08)
  }
  return { rx, ry }
}

/**
 * What an open hand focuses: the most recent highlight whose kind (word, sentence, paragraph) was
 * held for at least `minMs` before `t`. Opening the hand from one finger passes through two and
 * three, so a kind that only flashed by on the way is skipped.
 */
export function steadyHighlight<K, U>(history: { t: number; kind: K; unit: U }[], t: number, minMs: number): U | null {
  let end = t
  let i = history.length - 1
  while (i >= 0 && history[i]!.t > t) i--
  while (i >= 0) {
    const kind = history[i]!.kind
    const last = history[i]!.unit
    let start = history[i]!.t
    while (i >= 0 && history[i]!.kind === kind) start = history[i--]!.t
    if (end - start >= minMs) return last
    end = start
  }
  return null
}
