export type Landmark = { x: number; y: number; z: number }
export type Hand = { landmarks: Landmark[]; handedness: 'Left' | 'Right'; score: number }
export type HandFrame = { t: number; hands: Hand[] }

type Point = Pick<Landmark, 'x' | 'y'>

const fingerJoints = {
  index: [5, 6, 8],
  middle: [9, 10, 12],
  ring: [13, 14, 16],
  pinky: [17, 18, 20],
} as const

type NonThumbFinger = keyof typeof fingerJoints

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function classifyFinger(hand: Hand, finger: NonThumbFinger): boolean | undefined {
  const [mcpIndex, pipIndex, tipIndex] = fingerJoints[finger]
  const { landmarks } = hand
  const wrist = landmarks[0]
  const middleMcp = landmarks[fingerJoints.middle[0]]
  const mcp = landmarks[mcpIndex]
  const pip = landmarks[pipIndex]
  const tip = landmarks[tipIndex]
  if (!wrist || !middleMcp || !mcp || !pip || !tip) return undefined

  const palmSize = distance(wrist, middleMcp)
  return distance(wrist, tip) > distance(wrist, pip) * 1.15
    && distance(tip, mcp) > 0.55 * palmSize
}

export function fingerExtended(hand: Hand, finger: NonThumbFinger): boolean {
  return classifyFinger(hand, finger) === true
}

/**
 * A folded hand with the thumb pointing down: its tip is the lowest point, well below its base. The
 * index has to be folded; one of the other fingers may look straight, since a loose fist often reads so.
 */
export function isThumbsDown(hand: Hand): boolean {
  const { landmarks } = hand
  const [wrist, thumbBase, tip, middle] = [landmarks[0], landmarks[2], landmarks[4], landmarks[9]]
  if (!wrist || !thumbBase || !tip || !middle || classifyFinger(hand, 'index') !== false) return false
  if ((['middle', 'ring', 'pinky'] as const).filter(finger => classifyFinger(hand, finger) !== false).length > 1) return false
  return tip.y - thumbBase.y >= 0.6 * distance(wrist, middle)
    && landmarks.every((point, index) => index === 4 || point.y < tip.y)
}

type ObservedHand = { handedness: Hand['handedness']; wrist: Point }

export function matchHands<PreviousHand extends ObservedHand>(
  visible: ObservedHand[],
  previous: PreviousHand[],
): Map<ObservedHand, PreviousHand> {
  const priorByHand = new Map<ObservedHand, PreviousHand>()
  for (const label of ['Left', 'Right'] as const) {
    const current = visible.filter(hand => hand.handedness === label)
    const prior = previous.filter(hand => hand.handedness === label)
    if (!current.length || !prior.length) continue

    // If both hands share a label, preserve their wrist order across frames.
    if (current.length === prior.length) {
      current.sort((a, b) => a.wrist.x - b.wrist.x)
      prior.sort((a, b) => a.wrist.x - b.wrist.x)
      current.forEach((hand, index) => {
        const match = prior[index]
        if (match) priorByHand.set(hand, match)
      })
      continue
    }

    // When one of the hands sharing a label appears or disappears, match the closest wrist.
    const matches = current.flatMap(hand =>
      prior.map(match => ({ hand, match, distance: distance(hand.wrist, match.wrist) })),
    ).sort((a, b) => a.distance - b.distance)
    const closest = matches[0]
    if (closest) priorByHand.set(closest.hand, closest.match)
  }
  return priorByHand
}
