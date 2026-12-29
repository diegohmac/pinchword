import { createHash, generateKeyPairSync, verify, type KeyObject } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { assetsToUpload, releaseFor, releaseNotes, versionProblem } from '../scripts/releasePlan.ts'
import { serveUpdate, stageWithSquirrel } from './macUpdate.ts'
import { compareVersions, readRelease, signRelease, type Release } from './release.ts'
import { createUpdates, type UpdateDeps } from './updates.ts'

const makeKeys = () => {
  const [ed25519, mlDsa65] = [generateKeyPairSync('ed25519'), generateKeyPairSync('ml-dsa-65')]
  const pem = (key: KeyObject) => key.export({ type: 'spki', format: 'pem' }) as string
  return {
    privateKeys: { ed25519: ed25519.privateKey, mlDsa65: mlDsa65.privateKey },
    publicKeys: { ed25519: pem(ed25519.publicKey), mlDsa65: pem(mlDsa65.publicKey) },
  }
}
const keys = makeKeys()
const other = makeKeys()
const { publicKeys } = keys
const dir = mkdtempSync(join(tmpdir(), 'pinchword-updates-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const MAC = new TextEncoder().encode('mac installer')
const WINDOWS = new TextEncoder().encode('windows installer, a little longer')
const ZIP = new TextEncoder().encode('mac update zip')
const release = (version: string) => releaseFor(version, '2026-12-12', { mac: MAC, macUpdate: ZIP, windows: WINDOWS })

describe('the release record', () => {
  it('reads back what was signed, and nothing signed by another key or changed after', () => {
    const record = signRelease(release('0.2.0'), keys.privateKeys)
    expect(readRelease(record, publicKeys)).toEqual(release('0.2.0'))
    expect(() => readRelease(signRelease(release('0.2.0'), other.privateKeys), publicKeys)).toThrow(/signature/)
    const changed = JSON.parse(record) as { release: string; signature: string }
    changed.release = changed.release.replace('0.2.0', '0.9.0')
    expect(() => readRelease(JSON.stringify(changed), publicKeys)).toThrow(/signature/)
  })

  it('needs both signatures, each from its own key', () => {
    const [ours, theirs] = [keys.privateKeys, other.privateKeys]
    expect(() => readRelease(signRelease(release('0.2.0'), { ...ours, mlDsa65: theirs.mlDsa65 }), publicKeys)).toThrow(/signature/)
    expect(() => readRelease(signRelease(release('0.2.0'), { ...ours, ed25519: theirs.ed25519 }), publicKeys)).toThrow(/signature/)
    const record = JSON.parse(signRelease(release('0.2.0'), ours)) as Record<string, unknown>
    const changed = (fields: Record<string, unknown>) => () => readRelease(JSON.stringify({ ...record, ...fields }), publicKeys)
    for (const field of ['signature', 'signatureMlDsa65']) {
      expect(changed({ [field]: undefined })).toThrow(/both keys/)
      expect(changed({ [field]: null })).toThrow(/both keys/)
      expect(changed({ [field]: '' })).toThrow(/signature/)
      expect(changed({ [field]: String(record[field]).slice(4) })).toThrow(/signature/)
    }
    expect(changed({ signatureMlDsa65: record.signature })).toThrow(/signature/)
    // A key of the wrong kind can't stand in for the other, even when it signed.
    const oneKey = { ed25519: ours.ed25519, mlDsa65: ours.ed25519 }
    expect(() => readRelease(signRelease(release('0.2.0'), oneKey), { ...publicKeys, mlDsa65: publicKeys.ed25519 })).toThrow(/ml-dsa-65/)
  })

  it('still reads in versions up to 1.0.1, which only know the Ed25519 signature', () => {
    // What 1.0.1 does with a record, which fits in the 64 KiB it reads.
    const record = signRelease(release('1.1.0'), keys.privateKeys)
    const { release: text, signature } = JSON.parse(record) as { release: string; signature: string }
    expect(verify(null, Buffer.from(text), publicKeys.ed25519, Buffer.from(signature, 'base64'))).toBe(true)
    expect(JSON.parse(text)).toEqual(release('1.1.0'))
    expect(Buffer.byteLength(record)).toBeLessThan(16 * 1024)
  })

  it('refuses a signed release whose files could be anything', () => {
    const odd = (change: (r: Release) => void) => {
      const r = release('0.2.0')
      change(r)
      return () => readRelease(signRelease(r, keys.privateKeys), publicKeys)
    }
    expect(odd((r) => (r.files.windows!.path = '../../evil.exe'))).toThrow(/windows/)
    expect(odd((r) => (r.files.mac!.path = 'download/v0.1.0/Pinchword-Mac.dmg'))).toThrow(/mac/)
    expect(odd((r) => (r.files.windows!.size = 0))).toThrow(/windows/)
    expect(odd((r) => (r.files.windows!.sha512 = 'short'))).toThrow(/windows/)
    expect(odd((r) => (r.version = '1.0'))).toThrow(/version/)
    const later = release('0.2.0')
    Object.assign(later.files, { linux: later.files.mac })
    expect(readRelease(signRelease(later, keys.privateKeys), publicKeys).files).toEqual(release('0.2.0').files)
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

  it('uploads what a GitHub release is missing, installers before the record', () => {
    const files = [{ name: 'Pinchword-Mac.dmg', size: 3 }, { name: 'Pinchword-Windows.exe', size: 4 }, { name: 'release.json', size: 1 }]
    expect(assetsToUpload([files[2]!, ...files.slice(0, 2)], [])).toEqual({ upload: ['Pinchword-Mac.dmg', 'Pinchword-Windows.exe', 'release.json'], wrong: [] })
    expect(assetsToUpload(files, [{ name: 'Pinchword-Mac.dmg', size: 3 }, { name: 'Pinchword-Windows.exe', size: 2 }]))
      .toEqual({ upload: ['Pinchword-Windows.exe', 'release.json'], wrong: ['Pinchword-Windows.exe'] })
    expect(assetsToUpload(files, files)).toEqual({ upload: [], wrong: [] })
  })

  it('links the notes to what changed since the last version, when there was one', () => {
    expect(releaseNotes('o/r', '0.2.0', '0.1.1')).toMatch(/^Download Pinchword-Mac\.dmg for Mac or Pinchword-Windows\.exe for Windows\./)
    expect(releaseNotes('o/r', '0.2.0', '0.1.1')).toMatch(/Changes since 0\.1\.1: https:\/\/github\.com\/o\/r\/compare\/v0\.1\.1\.\.\.v0\.2\.0$/)
    expect(releaseNotes('o/r', '0.1.0', null)).not.toMatch(/Changes/)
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
    platform, version: '0.1.0', downloads: 'https://downloads.test', website: 'https://pinchword.test/#download', publicKeys, folder, fetch,
    run: (file, args) => runs.push({ file, args }), openExternal: (url) => opened.push(url), warn: (m) => warnings.push(m),
  })
  return { updates, asked, runs, opened, warnings, folder }
}

const published = (version: string, key = keys.privateKeys) => ({
  'latest/download/release.json': signRelease(release(version), key),
  [`download/v${version}/Pinchword-Windows.exe`]: WINDOWS,
})

describe('updating', () => {
  it('on Windows, downloads a newer version, offers a restart, and runs its installer once as the app quits', async () => {
    const { updates, runs, folder } = updater('win32', published('0.2.0'))
    await updates.check()
    expect(updates.current()).toEqual({ action: 'restart', version: '0.2.0' })
    expect(readFileSync(join(folder, 'Pinchword-Windows.exe'))).toEqual(Buffer.from(WINDOWS))
    expect(updates.apply()).toBe(true)
    updates.installOnQuit()
    updates.installOnQuit()
    expect(runs).toEqual([{ file: join(folder, 'Pinchword-Windows.exe'), args: ['--updated', '/S', '--force-run'] }])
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
    expect([asked, opened, runs]).toEqual([['latest/download/release.json'], ['https://pinchword.test/#download'], []])
  })

  it('offers nothing for the same or an older version, or a record signed by anyone else', async () => {
    for (const files of [published('0.1.0'), published('0.0.9'), published('0.2.0', other.privateKeys)]) {
      const { updates, asked } = updater('win32', files)
      await updates.check()
      expect(updates.current()).toBeNull()
      expect(asked).toEqual(['latest/download/release.json'])
    }
  })

  it('throws away an installer that isn’t the one the record describes, and runs nothing', async () => {
    const swapped = { ...published('0.2.0'), 'download/v0.2.0/Pinchword-Windows.exe': new TextEncoder().encode('windows installer, but not ours') }
    const longer = { ...published('0.2.0'), 'download/v0.2.0/Pinchword-Windows.exe': new Uint8Array(WINDOWS.byteLength + 1) }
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
    writeFileSync(join(folder, 'Pinchword-Windows.exe'), 'changed')
    updates.installOnQuit()
    expect(runs).toEqual([])
    expect(warnings).toEqual(['[updates] The downloaded installer changed.'])
  })

  it('stays quiet when the site can’t be reached or answers with something that isn’t a record', async () => {
    const answers: Record<string, string>[] = [{}, { 'latest/download/release.json': 'x'.repeat(70_000) }, { 'latest/download/release.json': '<html>' }]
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
    expect(asked).toEqual(['latest/download/release.json'])
    expect(createHash('sha512').update(WINDOWS).digest('base64')).toBe(release('0.2.0').files.windows!.sha512)
  })
})

describe('a download that can’t be written', () => {
  it('gives up and checks again later instead of waiting forever', async () => {
    const big = new Uint8Array(4 * 1024 * 1024)
    const files = { 'latest/download/release.json': signRelease(releaseFor('0.2.0', '2026-12-12', { mac: MAC, macUpdate: ZIP, windows: big }), keys.privateKeys), 'download/v0.2.0/Pinchword-Windows.exe': big }
    // A folder where the installer should be makes every write fail, as a full disk would.
    const { fetch } = site(files)
    const folder = mkdtempSync(join(dir, 'full-'))
    const warnings: string[] = []
    const updates = createUpdates({
      platform: 'win32', version: '0.1.0', downloads: 'https://downloads.test', website: '', publicKeys, folder,
      fetch: async (url, init) => {
        if (url.endsWith('.exe')) mkdirSync(join(folder, 'Pinchword-Windows.exe'), { recursive: true })
        return fetch(url, init)
      },
      run: () => {}, openExternal: () => {}, warn: (m) => warnings.push(m),
    })
    await updates.check()
    expect([updates.current(), warnings.length]).toEqual([null, 1])
  })
})

describe('a signed Mac', () => {
  const withZip = (version: string) => ({ ...published(version), [`download/v${version}/Pinchword-Mac.zip`]: ZIP })
  const signedMac = (files: Record<string, Uint8Array | string>, stageMac: (zip: string) => Promise<void>) => {
    const { fetch } = site(files)
    const warnings: string[] = []
    const updates = createUpdates({
      platform: 'darwin', version: '0.1.0', downloads: 'https://downloads.test', website: 'https://pinchword.test/#download', publicKeys,
      folder: mkdtempSync(join(dir, 'mac-')), fetch, run: () => {}, openExternal: () => {}, stageMac, warn: (m) => warnings.push(m),
    })
    return { updates, warnings }
  }

  it('hands the checked zip to macOS’s updater and offers a restart', async () => {
    const staged: string[] = []
    const { updates } = signedMac(withZip('0.2.0'), async (zip) => void staged.push(readFileSync(zip, 'utf8')))
    await updates.check()
    expect([updates.current(), staged]).toEqual([{ action: 'restart', version: '0.2.0' }, ['mac update zip']])
    expect(updates.apply()).toBe(true)
  })

  it('offers the website when macOS’s updater refuses, and tries a failed download again later', async () => {
    const refused = signedMac(withZip('0.2.0'), async () => { throw new Error('not signed by the same developer') })
    await refused.updates.check()
    expect(refused.updates.current()).toEqual({ action: 'download', version: '0.2.0' })
    expect(refused.warnings[0]).toMatch(/same developer/)

    const staged: string[] = []
    const broken = signedMac({ ...withZip('0.2.0'), 'download/v0.2.0/Pinchword-Mac.zip': 'another zip' }, async (zip) => void staged.push(zip))
    await broken.updates.check()
    expect([broken.updates.current(), staged]).toEqual([null, []])
  })
})

describe('handing a zip to macOS’s updater', () => {
  /** A stand in for Squirrel: reads the feed like Squirrel does, then the zip it points at. */
  function squirrel(after: (zip: Buffer, emit: EventEmitter) => void) {
    const emit = new EventEmitter()
    let feed = ''
    return Object.assign(emit, {
      setFeedURL: ({ url }: { url: string }) => void (feed = url),
      checkForUpdates: () => void (async () => {
        const { url } = (await (await fetch(feed)).json()) as { url: string }
        after(Buffer.from(await (await fetch(url)).arrayBuffer()), emit)
      })(),
    })
  }

  it('serves the zip only at the address in the feed, and stops serving it afterwards', async () => {
    const zip = join(dir, 'update.zip')
    writeFileSync(zip, 'the update')
    let got = ''
    let feedAddress = ''
    const fake = squirrel((bytes, emit) => {
      got = bytes.toString()
      emit.emit('update-downloaded')
    })
    const setFeed = fake.setFeedURL
    fake.setFeedURL = (options) => {
      feedAddress = options.url
      setFeed(options)
    }
    await stageWithSquirrel(fake, zip)
    expect(got).toBe('the update')
    expect(feedAddress).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}\/feed\.json$/)
    await expect(fetch(feedAddress)).rejects.toThrow()
  })

  it('fails when the updater refuses, finds nothing, can’t start, or takes too long', async () => {
    const zip = join(dir, 'update.zip')
    writeFileSync(zip, 'the update')
    await expect(stageWithSquirrel(squirrel((_, emit) => emit.emit('error', new Error('code signature'))), zip)).rejects.toThrow(/code signature/)
    await expect(stageWithSquirrel(squirrel((_, emit) => emit.emit('update-not-available')), zip)).rejects.toThrow(/no update/)
    const unsigned = Object.assign(new EventEmitter(), { setFeedURL: () => { throw new Error('Could not get code signature') }, checkForUpdates: () => {} })
    await expect(stageWithSquirrel(unsigned, zip)).rejects.toThrow(/code signature/)
    const slow = squirrel(() => {})
    await expect(stageWithSquirrel(slow, zip, 200)).rejects.toThrow(/too long/)
    // An error after the wait gave up goes to the log instead of crashing the app.
    expect(() => slow.emit('error', new Error('late'))).not.toThrow()
  })

  it('answers nothing at a guessed address', async () => {
    const zip = join(dir, 'update.zip')
    writeFileSync(zip, 'the update')
    const served = await serveUpdate(zip)
    const origin = new URL(served.feed).origin
    expect((await fetch(`${origin}/feed.json`)).status).toBe(404)
    expect((await fetch(`${origin}/update.zip`)).status).toBe(404)
    served.close()
  })
})
