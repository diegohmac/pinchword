import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { ROOT } from '../server/serve.ts'
import { readCli } from './commands.ts'
import { filesIn, matches, PACKAGE } from './handFiles.ts'
import { cmdFile, desktopEntry, desktopFromRegistry, launcher } from './icon.ts'

const dir = mkdtempSync(join(tmpdir(), 'gestiq-desktop-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the launcher', () => {
  const odd = { folder: `/Users/O'Brien "$(touch nope)" \`id\``, node: '/opt/no de', path: "/a'b:/c $HOME", cli: 'codex' as const }
  it('keeps any folder name as plain text in the Mac and Linux script', () => {
    const script = launcher('launch.sh', odd).split('[ -x')[0]!
    const out = execFileSync('/bin/sh', ['-c', `${script}\nprintf '%s|' "$folder" "$node" "$PATH" "$REWRITE_CLI"`], { encoding: 'utf8', env: { HOME: '/h' } })
    expect(out).toBe(`${odd.folder}|${odd.node}|${odd.path}:/h/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin|codex|`)
  })
  it('keeps any folder name as plain text in the Windows script', () => {
    const script = launcher('launch.mjs', { ...odd, folder: "C:\\Users\\O'Brien\\gestiq" })
    expect(script).toContain(`const folder = "C:\\\\Users\\\\O'Brien\\\\gestiq"`)
    expect(script).toContain('process.env.REWRITE_CLI = "codex"')
    expect(script).not.toMatch(/@[A-Z]+@/)
    writeFileSync(join(dir, 'launch.mjs'), script)
    execFileSync(process.execPath, ['--check', join(dir, 'launch.mjs')])
  })
  it('escapes what a .desktop file and a .cmd file treat as their own', () => {
    expect(desktopEntry('/home/a%b')).toContain('Exec=/bin/sh "/home/a%%b/launch.sh"\n')
    expect(cmdFile('C:\\100%\\node.exe', 'C:\\x\\launch.mjs')).toContain('start "Gestiq" /min "C:\\100%%\\node.exe" "C:\\x\\launch.mjs"\r\n')
  })
})

describe('the Windows desktop', () => {
  it('is found where OneDrive or a language moved it, when PowerShell can’t say', () => {
    const printed = (value: string) => `\r\nHKEY_CURRENT_USER\\Software\\User Shell Folders\r\n    Desktop    REG_EXPAND_SZ    ${value}\r\n\r\n`
    const env = { USERPROFILE: 'C:\\Users\\Ana' }
    expect(desktopFromRegistry(printed('%USERPROFILE%\\OneDrive\\Área de Trabalho'), env)).toBe('C:\\Users\\Ana\\OneDrive\\Área de Trabalho')
    expect(desktopFromRegistry('ERROR: nothing', env)).toBeNull()
  })
})

describe('the command', () => {
  it('takes only the two CLIs', () => {
    expect(readCli([])).toBeNull()
    expect(readCli(['--cli', 'codex'])).toBe('codex')
    for (const args of [['--cli'], ['--cli', 'gemini'], ['codex'], ['--cli', 'claude', 'x']]) expect(() => readCli(args)).toThrow(/Use one of these/)
  })
  it('tells an old Node.js what to do', () => {
    const old = join(dir, 'old.mjs')
    writeFileSync(old, `Object.defineProperty(process, 'versions', { value: { node: '20.1.0' } })\nprocess.argv[2] = 'install'\nawait import(${JSON.stringify(join(ROOT, 'gestiq.mjs'))})`)
    expect(() => execFileSync(process.execPath, [old], { stdio: 'pipe' })).toThrow(/This computer has 20\.1\.0\. Install a newer version from nodejs\.org, then run this again\./)
  })
})

describe('the hand tracking files', () => {
  it('come from the same MediaPipe package as the page', () => {
    const version = /tasks-vision-([\d.]+)\.tgz/.exec(PACKAGE.url)![1]
    expect(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies['@mediapipe/tasks-vision']).toBe(version)
    expect(readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8')).toContain(`integrity: ${PACKAGE.integrity}`)
  })
  it('are read out of the package, only from the folder asked for', () => {
    mkdirSync(join(dir, 'package', 'wasm', 'deep'), { recursive: true })
    const big = Buffer.alloc(1500, 7)
    writeFileSync(join(dir, 'package', 'wasm', 'a.wasm'), big)
    writeFileSync(join(dir, 'package', 'wasm', 'b.js'), 'b')
    writeFileSync(join(dir, 'package', 'wasm', 'deep', 'c.js'), 'c')
    writeFileSync(join(dir, 'package', 'index.js'), 'no')
    execFileSync('tar', ['--format=ustar', '-czf', 'p.tgz', 'package'], { cwd: dir, env: { ...process.env, COPYFILE_DISABLE: '1' } })
    const files = filesIn(readFileSync(join(dir, 'p.tgz')), 'package/wasm')
    expect([...files.keys()].sort()).toEqual(['a.wasm', 'b.js'])
    expect(files.get('a.wasm')!.equals(big)).toBe(true)
  })
  it('are refused when they aren’t what was pinned', () => {
    expect(matches(Buffer.from('x'), PACKAGE.integrity)).toBe(false)
  })
})
