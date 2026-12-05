import { useState } from 'react'
import type { Provider } from '../lib/api.ts'

const DATA_NOTE: Record<Provider, string> = {
  claude:
    'Your script is saved in this browser only. When you ask for versions, your script is sent to Claude through the Claude CLI on this computer.',
  codex:
    'Your script is saved in this browser only. When you ask for versions, your script is sent to Codex through the Codex CLI on this computer.',
}

type Props = {
  provider: Provider
  initialText: string
  initialGoal: number | null
  onStart: (text: string, goalSeconds: number) => void
}

export function StartScreen({ provider, initialText, initialGoal, onStart }: Props) {
  const [text, setText] = useState(initialText)
  const [goal, setGoal] = useState(initialGoal ? String(initialGoal) : '')
  const goalNum = Number(goal)
  const valid = text.trim().length > 0 && Number.isInteger(goalNum) && goalNum >= 5 && goalNum <= 600

  return (
    <form
      className="win start"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) onStart(text, goalNum)
      }}
    >
      <h1>Paste your script</h1>
      <textarea
        className="paste"
        aria-label="Script"
        placeholder="Paste the script you want to tighten"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      <div className="goalrow">
        <label htmlFor="goal">Goal</label>
        <input
          id="goal"
          inputMode="numeric"
          value={goal}
          onChange={(e) => setGoal(e.target.value.replace(/[^\d]/g, ''))}
        />
        <span className="hint">seconds read aloud</span>
        <button className="btn primary" type="submit" disabled={!valid}>
          Start editing
        </button>
      </div>
      <p className="note">{DATA_NOTE[provider]}</p>
    </form>
  )
}
