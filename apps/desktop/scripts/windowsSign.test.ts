import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isPortableExecutable, judgeWindowsFiles, readSignature, signFile, type Exec } from './windowsSign.ts'

const dir = mkdtempSync(join(tmpdir(), 'pinchword-sign-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const PUBLISHER = 'MACHADO LABS PRODUCTIONS LTDA'
const ours = `Signer #0:\n  Subject: /C=BR/O=${PUBLISHER}/CN=${PUBLISHER}\n  Timestamp time: Dec 12 2026\nSignature verification: ok\n`
const env = { WIN_SIGN_ROOTS: 'roots.pem', WIN_SIGN_LIBRARY: 'lib', WIN_SIGN_ALIAS: 'alias', WIN_SIGN_CHAIN: 'chain', WIN_PUBLISHER_NAME: PUBLISHER }

describe('reading signatures', () => {
  it('tells signed, valid, signer and timestamp apart', () => {
    expect(readSignature(ours, 0)).toEqual({ signed: true, valid: true, signer: PUBLISHER, timestamped: true })
    expect(readSignature('No signature found.', 1)).toMatchObject({ signed: false, valid: false })
    expect(readSignature(ours.replace('ok', 'failed'), 1)).toMatchObject({ signed: true, valid: false })
  })

  it('knows a Windows program by its header, not its name', () => {
    const pe = Buffer.alloc(128)
    pe.write('MZ', 0, 'latin1')
    pe.writeUInt32LE(64, 0x3c)
    pe.write('PE\0\0', 64, 'latin1')
    writeFileSync(join(dir, 'real.txt'), pe)
    writeFileSync(join(dir, 'fake.exe'), 'MZ but not really a program, just text long enough to read a header from it')
    expect([isPortableExecutable(join(dir, 'real.txt')), isPortableExecutable(join(dir, 'fake.exe'))]).toEqual([true, false])
  })
})

describe('signing a file', () => {
  /** osslsigncode says the file is unsigned until jsign has run on it. jsign fails `failures` times first. */
  function tools(failures = 0) {
    const calls: string[] = []
    const signedFiles = new Set<string>()
    const exec: Exec = async (command, args) => {
      calls.push(command)
      const file = args.at(command === 'jsign' ? -1 : 2)!
      if (command === 'jsign') {
        if (failures-- > 0) return { status: 1, output: 'SimplySign: no token' }
        signedFiles.add(file)
        writeFileSync(file, `${readFileSync(file, 'utf8')} signed`)
        return { status: 0, output: '' }
      }
      return signedFiles.has(file) ? { status: 0, output: ours } : { status: 1, output: 'No signature found.' }
    }
    return { exec, calls }
  }

  it('signs a copy, checks it, then puts it in place, and records it', async () => {
    const file = join(dir, 'Pinchword.exe')
    writeFileSync(file, 'program')
    const record = join(dir, 'record.jsonl')
    const { exec, calls } = tools(1)
    expect(await signFile(file, { ...env, WIN_SIGN_RECORD: record }, { exec, sleep: async () => {} })).toBe('signed')
    expect(readFileSync(file, 'utf8')).toBe('program signed')
    expect(calls).toEqual(['osslsigncode', 'jsign', 'jsign', 'osslsigncode'])
    expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual({ file, result: 'signed', signer: PUBLISHER })
  })

  it('leaves the original untouched when signing keeps failing', async () => {
    const file = join(dir, 'Other.exe')
    writeFileSync(file, 'program')
    await expect(signFile(file, env, { exec: tools(5).exec, sleep: async () => {} })).rejects.toThrow(/SimplySign/)
    expect(readFileSync(file, 'utf8')).toBe('program')
  })

  it('refuses a file whose existing signature doesn’t verify', async () => {
    const file = join(dir, 'Broken.dll')
    writeFileSync(file, 'library')
    const exec: Exec = async () => ({ status: 1, output: ours.replace('ok', 'failed') })
    await expect(signFile(file, env, { exec })).rejects.toThrow(/doesn’t verify/)
  })
})

describe('judging a Windows build', () => {
  const good = readSignature(ours, 0)
  const record = [{ file: 'x/__uninstaller.exe', signer: PUBLISHER }]
  it('passes ours and others’ valid signatures, and needs the uninstaller in the record', () => {
    const microsoft = { ...good, signer: 'Microsoft Corporation', timestamped: false }
    expect(judgeWindowsFiles([{ path: 'Pinchword.exe', signature: good, ours: true }, { path: 'd3dcompiler_47.dll', signature: microsoft, ours: false }], record, PUBLISHER)).toEqual([])
    expect(judgeWindowsFiles([], [], PUBLISHER)).toEqual(['The signing record doesn’t show the uninstaller was signed.'])
  })
  it('fails an unsigned file, our exe signed by someone else, and ours without a timestamp', () => {
    const problems = judgeWindowsFiles([
      { path: 'ffmpeg.dll', signature: readSignature('No signature found.', 1), ours: false },
      { path: 'Pinchword.exe', signature: { ...good, signer: 'Someone' }, ours: true },
      { path: 'libEGL.dll', signature: { ...good, timestamped: false }, ours: false },
    ], record, PUBLISHER)
    expect(problems).toEqual(['ffmpeg.dll isn’t signed.', `Pinchword.exe is signed by Someone, not ${PUBLISHER}.`, 'libEGL.dll is signed without a timestamp.'])
  })
})

describe('the release’s signing settings', async () => {
  const { builderArguments, platformEnvironment, releaseSettings } = await import('./releasePlan.ts')
  it('reads release.env, takes passwords from their files, and lets the shell win', () => {
    const text = '# comment\nCSC_LINK=/s/dev.p12\nCSC_KEY_PASSWORD_FILE=/s/dev.password\nAPPLE_TEAM_ID="TEAM"\nWIN_SIGN_ALIAS=\n'
    expect(releaseSettings(text, { APPLE_TEAM_ID: 'SHELL' }, (file) => `secret from ${file}\n`)).toEqual({ CSC_LINK: '/s/dev.p12', CSC_KEY_PASSWORD: 'secret from /s/dev.password' })
    const moved = () => { throw new Error('ENOENT') }
    expect(releaseSettings(text, {}, moved)).toEqual({ CSC_LINK: '/s/dev.p12', APPLE_TEAM_ID: 'TEAM' })
  })
  it('keeps each platform’s credentials out of the other’s pass', () => {
    const all = { PATH: '/bin', CSC_LINK: 'p12', CSC_KEY_PASSWORD: 'pw', APPLE_API_KEY: 'k', WIN_SIGN_ALIAS: 'a', WIN_CSC_LINK: 'old', ELECTRON_RUN_AS_NODE: '1' }
    expect(platformEnvironment(all, 'mac')).toEqual({ PATH: '/bin', CSC_LINK: 'p12', CSC_KEY_PASSWORD: 'pw', APPLE_API_KEY: 'k' })
    expect(platformEnvironment(all, 'windows')).toEqual({ PATH: '/bin', WIN_SIGN_ALIAS: 'a' })
  })
  it('notarizes a signed Mac pass and hands every Windows program to the hook', () => {
    expect(builderArguments('mac', true, { hook: '/h.ts' })).toContain('-c.mac.notarize=true')
    expect(builderArguments('mac', false, { hook: '/h.ts' })).toContain('-c.mac.identity=-')
    expect(builderArguments('windows', true, { hook: '/h.ts', publisher: 'P' })).toEqual(expect.arrayContaining(['-c.win.signtoolOptions.sign=/h.ts', '-c.win.signtoolOptions.publisherName=P', '-c.win.signExts=.dll']))
    expect(builderArguments('windows', false, { hook: '/h.ts' }).some((a) => a.includes('sign'))).toBe(false)
  })
})
