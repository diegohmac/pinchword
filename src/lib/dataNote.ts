import type { Cli } from './engines.ts'

/** Where the writer's text goes, shown under an empty editor and in Settings. */
export const DATA_NOTE: Record<Cli, string> = {
  claude:
    'Your text is saved on this computer only. When you ask for versions, your text is sent to Claude through the Claude CLI on this computer.',
  codex:
    'Your text is saved on this computer only. When you ask for versions, your text is sent to Codex through the Codex CLI on this computer.',
}
