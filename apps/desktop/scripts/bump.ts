// Prepares a release on this computer: sets the next version and makes its commit. Nothing is pushed.
//
//   pnpm bump            one patch past the newest release tag
//   pnpm bump --minor    at least a minor version past it (or --patch, --major)
//
// Then push, and run pnpm release. pnpm ship does all three.
import { bumpFrom, prepare, Refusal, run } from './prepare.ts'

const bump = bumpFrom(process.argv.slice(2), 'bump')
if (bump === null) process.exit(2)
process.exit(await run(() => {
  const { version, committed } = prepare(bump)
  if (!committed) throw new Refusal(`${version} is already set and not released yet. Push, then run pnpm release.`)
  console.log(`Pinchword ${version} is committed here, not pushed. Push it, then run pnpm release.`)
}))
