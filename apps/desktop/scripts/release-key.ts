// `pnpm release:key`: makes the two key pairs that sign releases, Ed25519 and ML-DSA-65, or whichever one is
// missing. The private halves stay in .secrets/ at the top of the repo and never go in git. The public halves
// are built into the app, which then only installs what both private keys signed. Losing either private key
// means installed apps can't take another update until people reinstall by hand, so keep a copy of both
// somewhere other than this computer.
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '../../..')
const secrets = join(root, '.secrets')
const pairs = [
  { name: 'Ed25519', make: () => generateKeyPairSync('ed25519'), privateFile: 'release-private.pem', publicFile: 'release-public.pem' },
  { name: 'ML-DSA-65', make: () => generateKeyPairSync('ml-dsa-65'), privateFile: 'release-mldsa65-private.pem', publicFile: 'release-mldsa65-public.pem' },
]

mkdirSync(secrets, { recursive: true, mode: 0o700 })
for (const { name, make, privateFile, publicFile } of pairs) {
  const privatePath = join(secrets, privateFile)
  const publicPath = join(import.meta.dirname, '../electron', publicFile)
  if (existsSync(privatePath)) {
    console.log(`${name}: ${privatePath} already exists. A new key would stop installed apps from taking updates, so it wasn’t changed.`)
    continue
  }
  if (existsSync(publicPath)) {
    console.error(`${name}: ${privatePath} is missing, but the app already has its public half. Restore it from your copy. A new key would stop installed apps from taking updates.`)
    process.exitCode = 1
    continue
  }
  const { privateKey, publicKey } = make()
  // `wx` never writes over a file.
  writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
  writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }), { flag: 'wx' })
  console.log(`${name}: saved the private key to ${privatePath}. Keep a copy off this computer.`)
  console.log(`${name}: saved the public key to ${publicPath}. Commit it.`)
}
