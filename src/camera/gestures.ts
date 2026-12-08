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

const fingers = ['index', 'middle', 'ring', 'pinky'] as const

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

function fingersCurled(hand: Hand): boolean {
  return fingers.every(finger => classifyFinger(hand, finger) === false)
}

/** Fingers curled with the thumb pointing down: its tip is the lowest point of the hand, well below its base. */
export function isThumbsDown(hand: Hand): boolean {
  const lms = hand.landmarks
  const [wrist, thumbMcp, tip, middleMcp] = [lms[0], lms[2], lms[4], lms[fingerJoints.middle[0]]]
  if (!wrist || !thumbMcp || !tip || !middleMcp || !fingersCurled(hand)) return false
  if (tip.y - thumbMcp.y < 0.6 * distance(wrist, middleMcp)) return false
  return lms.every((p, i) => i === 4 || p.y < tip.y)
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
