// Estimates how long a script takes to read aloud: spoken words at a pace, plus pauses.
export const DEFAULT_WPM = 150
export const PAUSE = { sentence: 0.25, clause: 0.1, paragraph: 0.4 } as const
const MIN_WPM = 80
const MAX_WPM = 300

const ABBREVIATIONS = new Set(['mr.', 'mrs.', 'ms.', 'dr.', 'st.', 'vs.', 'etc.', 'e.g.', 'i.e.', 'jr.', 'sr.'])
const SPOKEN_ABBREVIATIONS: Record<string, number> = { 'e.g.': 2, 'i.e.': 2, 'etc.': 3, 'vs.': 1 }

/** How many words it takes to say a whole number in English ("125" is "one hundred twenty five", 4). */
export function numberWordCount(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 1
  n = Math.floor(n)
  if (n <= 20) return 1
  if (n < 100) return n % 10 === 0 ? 1 : 2
  if (n < 1000) return 2 + (n % 100 === 0 ? 0 : numberWordCount(n % 100))
  const scales = [1e12, 1e9, 1e6, 1e3]
  for (const s of scales) {
    if (n >= s) {
      const head = numberWordCount(Math.floor(n / s)) + 1
      const rest = n % s
      return head + (rest === 0 ? 0 : numberWordCount(rest))
    }
  }
  return 1
}

/** Counts the words a person actually says, expanding numbers, money, percentages and symbols. */
export function spokenWordCount(text: string): number {
  let count = 0
  for (const raw of text.split(/\s+/)) {
    if (!raw) continue
    const lower = raw.toLowerCase()
    if (SPOKEN_ABBREVIATIONS[lower] !== undefined) {
      count += SPOKEN_ABBREVIATIONS[lower]
      continue
    }
    if (raw === '&' || raw === '+' || raw === '=') {
      count += 1
      continue
    }
    const token = raw.replace(/^[^\p{L}\p{N}$€£#@]+|[^\p{L}\p{N}%]+$/gu, '')
    if (!token) continue
    const num = token.match(/^([$€£])?(\d[\d,]*)(?:\.(\d+))?(%|k|m|bn)?$/i)
    if (num) {
      const whole = Number(num[2]!.replace(/,/g, ''))
      let words = numberWordCount(whole)
      if (num[3]) words += 1 + num[3].length // "point" plus each digit
      if (num[4]) words += 1 // percent, thousand, million, billion
      if (num[1]) words += 1 // dollars, euros, pounds
      count += words
      continue
    }
    count += 1
  }
  return count
}

/** Pause seconds from punctuation inside one paragraph. Abbreviations like "Dr." don't end a sentence. */
export function pauseSeconds(text: string): number {
  let seconds = 0
  for (const raw of text.split(/\s+/)) {
    if (!raw) continue
    if (ABBREVIATIONS.has(raw.toLowerCase())) continue
    if (/[.!?…]["')\]]*$/.test(raw)) seconds += PAUSE.sentence
    else if (/[,;:—–]["')\]]*$/.test(raw) || raw === '-' || raw === '—') seconds += PAUSE.clause
  }
  // The last sentence of a paragraph is followed by the paragraph pause instead.
  if (/[.!?…]["')\]]*\s*$/.test(text.trim())) seconds -= PAUSE.sentence
  return Math.max(0, seconds)
}

export function paragraphSeconds(text: string, wpm = DEFAULT_WPM): number {
  return (60 * spokenWordCount(text)) / wpm + pauseSeconds(text)
}

export function scriptSeconds(paragraphs: string[], wpm = DEFAULT_WPM): number {
  const nonEmpty = paragraphs.filter((p) => p.trim())
  const body = nonEmpty.reduce((s, p) => s + paragraphSeconds(p, wpm), 0)
  return body + Math.max(0, nonEmpty.length - 1) * PAUSE.paragraph
}

/** Words a minute implied by reading the script in `readSeconds`, or null when the read can't be used. */
export function paceFromRead(paragraphs: string[], readSeconds: number): number | null {
  const nonEmpty = paragraphs.filter((p) => p.trim())
  const words = nonEmpty.reduce((s, p) => s + spokenWordCount(p), 0)
  const pauses =
    nonEmpty.reduce((s, p) => s + pauseSeconds(p), 0) + Math.max(0, nonEmpty.length - 1) * PAUSE.paragraph
  const speaking = readSeconds - pauses
  if (words === 0 || !Number.isFinite(readSeconds) || speaking <= 0) return null
  const wpm = (60 * words) / speaking
  if (wpm < MIN_WPM || wpm > MAX_WPM) return null
  return Math.round(wpm)
}

/** 62 -> "1:02" */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
