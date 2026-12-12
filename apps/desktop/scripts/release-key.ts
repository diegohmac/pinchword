// `pnpm release:key`: makes the key pair that signs releases. The private half stays in .secrets/ at the
// top of the repo and never goes in git. The public half is built into the app, which then only installs
// what that private key signed. Losing the private key means installed apps can't take another update
// until people reinstall by hand, so keep a copy somewhere other than this computer.
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '../../..')
const privatePath = join(root, '.secrets/release-private.pem')
const publicPath = join(import.meta.dirname, '../electron/release-public.pem')

if (existsSync(privatePath)) {
  console.error(`${privatePath} already exists. A new key would stop installed apps from taking updates, so nothing was changed.`)
  process.exit(1)
}
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
mkdirSync(join(root, '.secrets'), { recursive: true, mode: 0o700 })
writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }))
console.log(`Saved the private key to ${privatePath}. Keep a copy off this computer.`)
console.log(`Saved the public key to ${publicPath}. Commit it.`)
