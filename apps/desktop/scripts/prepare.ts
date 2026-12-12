// The first half of a release, shared by pnpm bump and pnpm ship: sets the next version and makes its commit
// on this computer. A version already set and not yet released is kept, so a stopped ship can run again.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isVersion } from '../electron/release.ts'
import { newestRelease, nextVersion, withVersion, type Bump } from './releasePlan.ts'

export const root = join(import.meta.dirname, '..', '..', '..')
const PACKAGE = 'apps/desktop/package.json'
export const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

/** Why the command stopped, said to the person as it is. */
export class Refusal extends Error {}

/** The flag given, or null with a usage line when the arguments aren't one of them. */
export function bumpFrom(args: string[], command: string): Bump | undefined | null {
  const bump = args[0]?.replace(/^--/, '')
  if (args.length <= 1 && (bump === undefined || ['patch', 'minor', 'major'].includes(bump))) return bump as Bump | undefined
  console.error(`Usage: pnpm ${command} [--patch | --minor | --major]`)
  return null
}

/** Returns the version to release, and whether this run committed it. */
export function prepare(bump: Bump | undefined): { version: string; committed: boolean } {
  if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'master') throw new Refusal('Releases are made from master.')
  if (git('status', '--porcelain')) throw new Refusal('Commit your changes first, then run this again.')
  git('fetch', 'origin', '--tags', '--quiet')
  if (spawnSync('git', ['merge-base', '--is-ancestor', 'origin/master', 'HEAD'], { cwd: root }).status !== 0) {
    throw new Refusal('origin/master has commits this branch doesn’t. Pull them first.')
  }
  const released = newestRelease(git('tag', '--list', 'v*').split('\n'))
  if (released && !git('rev-list', `v${released}..HEAD`)) throw new Refusal(`Nothing new since v${released} to release.`)
  const text = readFileSync(join(root, PACKAGE), 'utf8')
  const current = (JSON.parse(text) as { version: string }).version
  if (!isVersion(current)) throw new Refusal(`${PACKAGE} has version "${current}", which isn’t an x.y.z version.`)
  const version = nextVersion(current, released, bump)
  if (version === current) return { version, committed: false }
  writeFileSync(join(root, PACKAGE), withVersion(text, version))
  git('commit', '--quiet', '--message', `chore(desktop): release version ${version}`, '--', PACKAGE)
  return { version, committed: true }
}

/** Runs `action`, and turns a refusal into its message and exit code 1. */
export async function run(action: () => void | Promise<void>): Promise<number> {
  try {
    await action()
    return 0
  } catch (error) {
    console.error(error instanceof Refusal ? error.message : error)
    return 1
  }
}
