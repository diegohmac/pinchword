import type { Kind } from './focusModel.ts'

const levels = { paragraph: 'Paragraphs', sentence: 'Sentences', word: 'Words' } as const

export function LevelIndicator({ level }: { level: Kind }) {
  return (
    <ul className="hm-levels">
      {Object.entries(levels).map(([kind, label]) => (
        <li key={kind} aria-current={kind === level ? 'step' : undefined}>{label}</li>
      ))}
    </ul>
  )
}
