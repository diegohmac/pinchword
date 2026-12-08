import type { Range } from '../lib/segment.ts'

/** Ranges in the revised sentence that are outside a common subsequence of words. */
export function wordDiff(original: string, revised: string): Range[] {
  if (original === revised) return []
  const before = original.match(/\S+/g) ?? []
  const after = Array.from(revised.matchAll(/\S+/g))
  const lengths = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1))

  for (let i = before.length - 1; i >= 0; i--) {
    const row = lengths[i]!
    const next = lengths[i + 1]!
    for (let j = after.length - 1; j >= 0; j--) {
      row[j] = before[i] === after[j]![0] ? next[j + 1]! + 1 : Math.max(next[j]!, row[j + 1]!)
    }
  }

  const ranges: Range[] = []
  let beforeIndex = 0
  let run: Range | undefined
  for (const [j, word] of after.entries()) {
    // When two subsequences tie, keep the earlier word in the revised sentence if possible.
    while (beforeIndex < before.length && before[beforeIndex] !== word[0]
      && lengths[beforeIndex + 1]![j]! >= lengths[beforeIndex]![j + 1]!) beforeIndex++
    if (before[beforeIndex] === word[0]) {
      beforeIndex++
      run = undefined
    } else {
      const end = word.index + word[0].length
      if (run) run.end = end
      else {
        run = { start: word.index, end }
        ranges.push(run)
      }
    }
  }
  return ranges
}
