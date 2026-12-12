// Which CLI, model, reasoning level and speed write the versions. Shared by the page and the
// server: the server only ever passes values from these lists to a CLI.

export type Cli = 'claude' | 'codex'
export const CLI_NAMES: Record<Cli, string> = { claude: 'Claude Code', codex: 'Codex' }
export const SIGN_IN_COMMANDS: Record<Cli, string> = { claude: 'claude auth login', codex: 'codex login' }
/** Each CLI's official install guide. The app opens these two addresses in the browser, and nothing else. */
export const INSTALL_PAGES: Record<Cli, string> = { claude: 'https://code.claude.com/docs/en/quickstart', codex: 'https://developers.openai.com/codex/cli' }

/** Why there are no versions. */
export const PROBLEMS = ['signIn', 'cliMissing', 'limit', 'failed'] as const
export type Problem = (typeof PROBLEMS)[number]
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type EngineSettings = { cli: Cli; model: string; effort: Effort; fast: boolean }
export type ModelInfo = { id: string; label: string; fast: boolean }

export const EFFORTS: { id: Effort; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'xhigh', label: 'Extra high' },
  { id: 'max', label: 'Max' },
]

export const MODELS: Record<Cli, ModelInfo[]> = {
  // Claude's fast mode only exists for Opus 5.5 and Fable 5.2.
  claude: [
    { id: 'claude-haiku-5-5', label: 'Haiku 5.5', fast: false },
    { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', fast: false },
    { id: 'claude-opus-5-5', label: 'Opus 5.5', fast: true },
    { id: 'claude-fable-5-2', label: 'Fable 5.2', fast: true },
  ],
  // Every listed Codex model offers the priority ("Fast") tier.
  codex: [
    { id: 'gpt-6.2-sol', label: 'GPT 6.2 Sol', fast: true },
    { id: 'gpt-6.2-astra', label: 'GPT 6.2 Astra', fast: true },
    { id: 'gpt-6.1-terra', label: 'GPT 6.1 Terra', fast: true },
    { id: 'gpt-6.1-sol', label: 'GPT 6.1 Sol', fast: true },
    { id: 'gpt-6-astra', label: 'GPT 6 Astra', fast: true },
    { id: 'gpt-6-sol', label: 'GPT 6 Sol', fast: true },
    { id: 'gpt-6-luna', label: 'GPT 6 Luna', fast: true },
    { id: 'gpt-5.6-luna', label: 'GPT 5.6 Luna', fast: true },
  ],
}

export const DEFAULT_SETTINGS: EngineSettings = { cli: 'claude', model: 'claude-haiku-5-5', effort: 'low', fast: false }

/** Returns valid settings, or null if anything is outside the lists. */
export function checkSettings(raw: unknown): EngineSettings | null {
  const s = raw as Partial<EngineSettings> | null
  if (!s || (s.cli !== 'claude' && s.cli !== 'codex')) return null
  const model = MODELS[s.cli].find((m) => m.id === s.model)
  if (!model || !EFFORTS.some((e) => e.id === s.effort) || typeof s.fast !== 'boolean') return null
  if (s.fast && !model.fast) return null
  return { cli: s.cli, model: model.id, effort: s.effort as Effort, fast: s.fast }
}

/** The settings after switching CLI or model: keeps what still applies, resets what doesn't. */
export function adjustSettings(s: EngineSettings, patch: Partial<EngineSettings>): EngineSettings {
  const cli = patch.cli ?? s.cli
  const models = MODELS[cli]
  const model = models.find((m) => m.id === (patch.model ?? (cli === s.cli ? s.model : undefined))) ?? models[0]!
  const fast = (patch.fast ?? s.fast) && model.fast
  return { cli, model: model.id, effort: patch.effort ?? s.effort, fast }
}

const KEY = 'pinchword:settings:v1'

export function loadSettings(): EngineSettings | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? checkSettings(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function saveSettings(s: EngineSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Without storage, the settings last until the window closes.
  }
}
