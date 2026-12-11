import { CLI_NAMES, SIGN_IN_COMMANDS, type Cli, type Problem } from '../lib/engines.ts'

/** Why there are no versions, and what to do about it. */
export function ProblemText({ problem, cli }: { problem: Problem; cli: Cli }) {
  const name = CLI_NAMES[cli]
  const other = CLI_NAMES[cli === 'claude' ? 'codex' : 'claude']
  switch (problem) {
    case 'stopped':
      return 'Gestiq isn’t running. Double click its icon, then try again. Your text is unchanged.'
    case 'signIn':
      return <>{name} needs you to sign in. Run <code>{SIGN_IN_COMMANDS[cli]}</code> in a terminal, then try again.</>
    case 'cliMissing':
      return `Gestiq couldn’t find ${name}. Install it, or pick ${other} in Settings.`
    case 'limit':
      return `You’ve reached your ${name} usage limit. Try again after it resets, or pick ${other} in Settings.`
    case 'failed':
      return `${name} couldn’t write usable versions. Try again. Your text is unchanged.`
  }
}
