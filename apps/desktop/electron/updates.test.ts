import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { releaseFor, uploads, versionProblem } from '../scripts/releasePlan.ts'
import { compareVersions, readRelease, signRelease, type Release } from './release.ts'
import { createUpdates, type UpdateDeps } from './updates.ts'

const keys = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' }) as string
const dir = mkdtempSync(join(tmpdir(), 'gestiq-updates-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const MAC = new TextEncoder().encode('mac installer')
const WINDOWS = new TextEncoder().encode('windows installer, a little longer')
const release = (version: string) => releaseFor(version, '2026-12-12', { mac: MAC, windows: WINDOWS })

describe('the release record', () => {
  it('reads back what was signed, and nothing signed by another key or changed after', () => {
    const record = signRelease(release('0.2.0'), keys.privateKey)
    expect(readRelease(record, publicKey)).toEqual(release('0.2.0'))
    expect(() => readRelease(signRelease(release('0.2.0'), other.privateKey), publicKey)).toThrow(/signature/)
    const changed = JSON.parse(record) as { release: string; signature: string }
    changed.release = changed.release.replace('0.2.0', '0.9.0')
    expect(() => readRelease(JSON.stringify(changed), publicKey)).toThrow(/signature/)
  })

  it('refuses a signed release whose files could be anything', () => {
    const odd = (change: (r: Release) => void) => {
      const r = release('0.2.0')
      change(r)
      return () => readRelease(signRelease(r, keys.privateKey), publicKey)
    }
    expect(odd((r) => (r.files.windows!.path = '../../evil.exe'))).toThrow(/windows/)
    expect(odd((r) => (r.files.mac!.path = 'releases/0.1.0/Gestiq-Mac.dmg'))).toThrow(/mac/)
    expect(odd((r) => (r.files.windows!.size = 0))).toThrow(/windows/)
    expect(odd((r) => (r.files.windows!.sha512 = 'short'))).toThrow(/windows/)
    expect(odd((r) => (r.version = '1.0'))).toThrow(/version/)
    expect(odd((r) => Object.assign(r.files, { linux: r.files.mac }))).toThrow(/linux/)
  })

  it('compares versions by number', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.1.9', '0.2.0')).toBeLessThan(0)
  })
})

describe('the release script', () => {
  it('only releases a version newer than every tag, or reruns one tagged on this commit', () => {
    expect(versionProblem('0.2.0', ['v0.1.0', 'v0.1.5'], null, 'abc')).toBeNull()
    expect(versionProblem('0.1.5', ['v0.1.0', 'v0.1.5'], 'abc', 'abc')).toBeNull()
    expect(versionProblem('0.1.5', ['v0.1.0', 'v0.1.5'], 'old', 'abc')).toMatch(/another commit/)
    expect(versionProblem('0.1.4', ['v0.1.5'], null, 'abc')).toMatch(/isn’t newer than the released 0.1.5/)
    expect(versionProblem('0.2', [], null, 'abc')).toMatch(/x.y.z/)
  })

  it('uploads the version’s files first and the record the app reads last', () => {
    const keys = uploads('0.2.0', '/staged').map((u) => u.key)
    expect(keys).toEqual([
      'releases/0.2.0/Gestiq-Mac.dmg', 'releases/0.2.0/Gestiq-Windows.exe', 'releases/0.2.0/release.json',
      'Gestiq-Mac.dmg', 'Gestiq-Windows.exe', 'release.json',
    ])
    expect(uploads('0.2.0', '/staged').at(-1)!.cache).toBe('no-cache')
  })
})

/** A downloads site with the given files, and a record of what was asked for. */
function site(files: Record<string, Uint8Array | string>) {
  const asked: string[] = []
  const fetch: UpdateDeps['fetch'] = async (url) => {
    const path = url.replace('https://downloads.test/', '')
    asked.push(path)
    const body = files[path]
    return body === undefined ? new Response('Not found', { status: 404 }) : new Response(body as BodyInit)
  }
  return { fetch, asked }
}

function updater(platform: NodeJS.Platform, files: Record<string, Uint8Array | string>, folder = mkdtempSync(join(dir, 'u-'))) {
  const { fetch, asked } = site(files)
  const runs: { file: string; args: string[] }[] = []
  const opened: string[] = []
  const warnings: string[] = []
  const updates = createUpdates({
    platform, version: '0.1.0', downloads: 'https://downloads.test', website: 'https://gestiq.test/#download', publicKey, folder, fetch,
    run: (file, args) => runs.push({ file, args }), openExternal: (url) => opened.push(url), warn: (m) => warnings.push(m),
  })
  return { updates, asked, runs, opened, warnings, folder }
}

const published = (version: string, key = keys.privateKey) => ({
  'release.json': signRelease(release(version), key),
  [`releases/${version}/Gestiq-Windows.exe`]: WINDOWS,
})

describe('updating', () => {
  it('on Windows, downloads a newer version, offers a restart, and runs its installer once as the app quits', async () => {
    const { updates, runs, folder } = updater('win32', published('0.2.0'))
    await updates.check()
    expect(updates.current()).toEqual({ action: 'restart', version: '0.2.0' })
    expect(readFileSync(join(folder, 'Gestiq-Windows.exe'))).toEqual(Buffer.from(WINDOWS))
    expect(updates.apply()).toBe(true)
    updates.installOnQuit()
    updates.installOnQuit()
    expect(runs).toEqual([{ file: join(folder, 'Gestiq-Windows.exe'), args: ['--updated', '/S', '--force-run'] }])
  })

  it('installs on a plain quit without opening the new version', async () => {
    const { updates, runs } = updater('win32', published('0.2.0'))
    await updates.check()
    updates.installOnQuit()
    expect(runs[0]!.args).toEqual(['--updated', '/S'])
  })

  it('on a Mac, offers the website and downloads nothing', async () => {
    const { updates, asked, opened, runs } = updater('darwin', published('0.2.0'))
    await updates.check()
    expect(updates.current()).toEqual({ action: 'download', version: '0.2.0' })
    expect(updates.apply()).toBe(false)
    updates.installOnQuit()
    expect([asked, opened, runs]).toEqual([['release.json'], ['https://gestiq.test/#download'], []])
  })

  it('offers nothing for the same or an older version, or a record signed by anyone else', async () => {
    for (const files of [published('0.1.0'), published('0.0.9'), published('0.2.0', other.privateKey)]) {
      const { updates, asked } = updater('win32', files)
      await updates.check()
      expect(updates.current()).toBeNull()
      expect(asked).toEqual(['release.json'])
    }
  })

  it('throws away an installer that isn’t the one the record describes, and runs nothing', async () => {
    const swapped = { ...published('0.2.0'), 'releases/0.2.0/Gestiq-Windows.exe': new TextEncoder().encode('windows installer, but not ours') }
    const longer = { ...published('0.2.0'), 'releases/0.2.0/Gestiq-Windows.exe': new Uint8Array(WINDOWS.byteLength + 1) }
    for (const files of [swapped, longer]) {
      const { updates, runs, warnings, folder } = updater('win32', files)
      await updates.check()
      updates.installOnQuit()
      expect([updates.current(), runs, existsSync(folder)]).toEqual([null, [], false])
      expect(warnings[0]).toMatch(/installer/)
    }
  })

  it('doesn’t run a downloaded installer that changed before quitting', async () => {
    const { updates, runs, warnings, folder } = updater('win32', published('0.2.0'))
    await updates.check()
    writeFileSync(join(folder, 'Gestiq-Windows.exe'), 'changed')
    updates.installOnQuit()
    expect(runs).toEqual([])
    expect(warnings).toEqual(['[updates] The downloaded installer changed.'])
  })

  it('stays quiet when the site can’t be reached or answers with something that isn’t a record', async () => {
    const answers: Record<string, string>[] = [{}, { 'release.json': 'x'.repeat(70_000) }, { 'release.json': '<html>' }]
    for (const files of answers) {
      const { updates, warnings } = updater('win32', files)
      await updates.check()
      expect(updates.current()).toBeNull()
      expect(warnings).toHaveLength(1)
    }
  })

  it('checks once at a time, and not again once a version is found', async () => {
    const { updates, asked } = updater('darwin', published('0.2.0'))
    await Promise.all([updates.check(), updates.check()])
    await updates.check()
    expect(asked).toEqual(['release.json'])
    expect(createHash('sha512').update(WINDOWS).digest('base64')).toBe(release('0.2.0').files.windows!.sha512)
  })
})

describe('a download that can’t be written', () => {
  it('gives up and checks again later instead of waiting forever', async () => {
    const big = new Uint8Array(4 * 1024 * 1024)
    const files = { 'release.json': signRelease(releaseFor('0.2.0', '2026-12-12', { mac: MAC, windows: big }), keys.privateKey), 'releases/0.2.0/Gestiq-Windows.exe': big }
    // A folder where the installer should be makes every write fail, as a full disk would.
    const { fetch } = site(files)
    const folder = mkdtempSync(join(dir, 'full-'))
    const warnings: string[] = []
    const updates = createUpdates({
      platform: 'win32', version: '0.1.0', downloads: 'https://downloads.test', website: '', publicKey, folder,
      fetch: async (url, init) => {
        if (url.endsWith('.exe')) mkdirSync(join(folder, 'Gestiq-Windows.exe'), { recursive: true })
        return fetch(url, init)
      },
      run: () => {}, openExternal: () => {}, warn: (m) => warnings.push(m),
    })
    await updates.check()
    expect([updates.current(), warnings.length]).toEqual([null, 1])
  })
})
