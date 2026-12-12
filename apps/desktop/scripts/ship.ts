// Releases in one go: what pnpm bump does, then pushes master and runs pnpm release.
//
//   pnpm ship            one patch past the newest release tag
//   pnpm ship --minor    at least a minor version past it (or --patch, --major)
//
// Run again after a stop, it keeps the version it set, pushes only if needed, and the release resumes.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { bumpFrom, git, prepare, Refusal, root, run } from './prepare.ts'

const bump = bumpFrom(process.argv.slice(2), 'ship')
if (bump === null) process.exit(2)
process.exit(await run(() => {
  const { version, committed } = prepare(bump)
  console.log(committed ? `Pinchword ${version} is committed.` : `Shipping ${version}, which is already set.`)
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/master')) git('push', '--quiet', 'origin', 'master')
  const release = spawnSync(process.execPath, [join(root, 'apps/desktop/scripts/release.ts')], { cwd: root, stdio: 'inherit' })
  if (release.status !== 0) throw new Refusal(`The release stopped. Fix what it said, then run pnpm ship again.`)
}))
