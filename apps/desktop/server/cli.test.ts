import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { EngineSettings } from '../src/lib/engines.ts'
import { askCli, claudeArgs, claudeFastAvailable, cleanEnv, codexArgs, readClaude, readCodex, resolveCli, shimTarget, stopRuns } from './cli.ts'
import { generateWords } from './rewrite.ts'

const dir = mkdtempSync(join(tmpdir(), 'pinchword-fake-cli-'))
const path = process.env.PATH
// The fakes come first on PATH, so the real CLIs never run.
beforeAll(() => void (process.env.PATH = `${dir}:${path}`))
afterAll(() => {
  process.env.PATH = path
  rmSync(dir, { recursive: true, force: true })
})

function fake(cli: 'claude' | 'codex', ...lines: string[]) {
  writeFileSync(join(dir, cli), ['#!/bin/sh', ...lines, ''].join('\n'))
  chmodSync(join(dir, cli), 0o755)
}
const settings: EngineSettings = { cli: 'claude', model: 'claude-haiku-5-5', effort: 'low', fast: false }

describe('running a CLI', () => {
  it('keeps a character that arrives split across two chunks', async () => {
    // "é" is the two bytes c3 a9; the fake CLI writes them in separate chunks with a pause between.
    fake('claude',
      'cat > /dev/null',
      "printf '{\"structured_output\":{\"alternatives\":[\"caf\\303'",
      'sleep 0.1',
      "printf '\\251\",\"na\\303\\257ve\",\"r\\303\\251sum\\303\\251\",\"d\\303\\251j\\303\\240 vu\"]}}'")
    const words = await generateWords({ script: 'It was basically fine.', sentence: 'It was basically fine.', word: 'basically', occurrence: 0 }, { settings })
    expect(words).toEqual(['café', 'naïve', 'résumé', 'déjà vu'])
  })

  it('runs in an empty folder that is gone afterwards, with the prompt on stdin and none of it in the arguments', async () => {
    const seen = join(dir, 'seen')
    fake('claude', `{ pwd; ls -a | wc -l; } > '${seen}'`, `printf '%s\\n' "$@" > '${seen}.args'`, `cat > '${seen}.in'`, `printf '{"structured_output":1}'`)
    await askCli('$(touch nope) `id` the text', {}, { settings })
    const [cwd, entries] = readFileSync(seen, 'utf8').split('\n')
    expect(cwd).toMatch(/pinchword-/)
    expect(Number(entries)).toBe(2)
    expect(existsSync(cwd!)).toBe(false)
    expect(readFileSync(`${seen}.in`, 'utf8')).toBe('$(touch nope) `id` the text')
    expect(readFileSync(`${seen}.args`, 'utf8')).not.toContain('the text')
  })

  it('stops the CLI and everything it started before settling', async () => {
    const beat = join(dir, 'beat')
    fake('claude', `(while true; do date +%s%N > '${beat}'; sleep 0.02; done) &`, 'wait')
    const stop = new AbortController()
    const asked = askCli('x', {}, { settings, signal: stop.signal })
    while (!existsSync(beat)) await new Promise((r) => setTimeout(r, 10))
    stop.abort()
    await expect(asked).rejects.toThrow('Cancelled.')
    const last = readFileSync(beat, 'utf8')
    await new Promise((r) => setTimeout(r, 150))
    expect(readFileSync(beat, 'utf8')).toBe(last)
  })

  it('stops a helper that ignores the request to stop, also after the CLI itself is gone', async () => {
    const beat = join(dir, 'stubborn')
    // The helper keeps none of the CLI's output open, so nothing but the group says it's still there.
    fake('claude', `(trap '' TERM; while true; do date +%s%N > '${beat}'; sleep 0.02; done) > /dev/null 2>&1 < /dev/null &`, 'wait')
    const stop = new AbortController()
    const asked = askCli('x', {}, { settings, signal: stop.signal })
    while (!existsSync(beat)) await new Promise((r) => setTimeout(r, 10))
    stop.abort()
    await expect(asked).rejects.toThrow('Cancelled.')
    await new Promise((r) => setTimeout(r, 50))
    const last = readFileSync(beat, 'utf8')
    await new Promise((r) => setTimeout(r, 150))
    expect(readFileSync(beat, 'utf8')).toBe(last)
  })

  it('doesn’t wait forever for output something outside the group holds open', async () => {
    // As on Windows, where a helper can't be found once the CLI that started it is gone.
    fake('claude', `touch "$0.holding"`, `perl -e 'use POSIX; setsid; sleep 8' &`, 'wait')
    const asked = askCli('x', {}, { settings })
    while (!existsSync(join(dir, 'claude.holding'))) await new Promise((r) => setTimeout(r, 10))
    await new Promise((r) => setTimeout(r, 200))
    const started = Date.now()
    void asked.catch(() => {})
    await stopRuns()
    expect(Date.now() - started).toBeLessThan(4_000)
    await expect(asked).rejects.toThrow('Cancelled.')
  })

  it('stops a check no request is waiting for when Pinchword stops', async () => {
    const left = join(dir, 'left')
    fake('claude', `touch '${left}.started'`, 'sleep 0.6', `touch '${left}.finished'`)
    const asked = claudeFastAvailable()
    while (!existsSync(`${left}.started`)) await new Promise((r) => setTimeout(r, 10))
    await stopRuns()
    expect(await asked).toBe(false)
    await new Promise((r) => setTimeout(r, 700))
    expect(existsSync(`${left}.finished`)).toBe(false)
  })

  it('gives up on a CLI that takes too long', async () => {
    fake('claude', 'exec sleep 20')
    await expect(askCli('x', {}, { settings, timeoutMs: 50 })).rejects.toMatchObject({ problem: 'failed' })
  })

  it('tells a missing CLI from one that needs a sign in', async () => {
    for (const said of ['Not logged in', 'Please sign in again. Incorrect API key provided: sk-abc']) {
      fake('codex', `echo "${said}" >&2`, 'exit 1')
      await expect(askCli('x', {}, { settings: { ...settings, cli: 'codex' } })).rejects.toMatchObject({ problem: 'signIn', message: 'Codex needs a sign in.' })
    }
    const before = process.env.PATH
    process.env.PATH = join(dir, 'nowhere')
    await expect(askCli('x', {}, { settings })).rejects.toMatchObject({ problem: 'cliMissing' })
    process.env.PATH = before
  })
})

describe('arguments', () => {
  it('turns off Claude Code’s tools, settings and MCP servers, and saves nothing', () => {
    const args = claudeArgs(settings, {})
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args).toEqual(expect.arrayContaining(['--strict-mcp-config', '--no-session-persistence', 'claude-haiku-5-5', 'low']))
  })
  it('keeps Codex in its read only sandbox with its tools off, and saves nothing', () => {
    const args = codexArgs({ cli: 'codex', model: 'gpt-6-luna', effort: 'high', fast: false }, '/schema.json')
    expect(args[args.indexOf('--sandbox') + 1]).toBe('read-only')
    for (const feature of ['shell_tool', 'unified_exec', 'view_image', 'browser_use']) expect(args[args.indexOf(feature) - 1]).toBe('--disable')
    expect(args).toEqual(expect.arrayContaining(['--ephemeral', '--ignore-user-config', 'web_search=disabled', 'approval_policy=never', 'model_reasoning_effort=high']))
  })
})

describe('what surrounds a run', () => {
  it('drops what an agent session leaves in the environment, but keeps how the writer signs in', () => {
    const kept = { PATH: '/bin', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CODE_USE_BEDROCK: '1', CODEX_HOME: '/x' }
    expect(cleanEnv({ ...kept, CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CODE_MESSAGING_TOKEN: 'm', CLAUDE_EFFORT: 'max', CODEX_SANDBOX: 'seatbelt' })).toEqual(kept)
  })
  it('runs what an npm .cmd file points at on Windows, never the .cmd itself', () => {
    const shim = '@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\nendLocal & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n'
    expect(shimTarget(shim)).toBe('node_modules\\@openai\\codex\\bin\\codex.js')
    expect(shimTarget('"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*')).toBe('node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe')
    const folder = join(dir, 'npm')
    mkdirSync(folder)
    writeFileSync(join(folder, 'codex.cmd'), shim)
    // What an old install left behind doesn't hide a working one.
    const native = join(dir, 'native')
    mkdirSync(native)
    writeFileSync(join(native, 'codex.exe'), '')
    expect(resolveCli('codex', { Path: `${folder};${native}` }, 'win32')).toEqual({ file: join(native, 'codex.exe'), before: [] })
    mkdirSync(join(folder, 'node_modules/@openai/codex/bin'), { recursive: true })
    writeFileSync(join(folder, 'node_modules/@openai/codex/bin/codex.js'), '')
    // The script needs Node.js: the one next to it, or any on the PATH. Never the app itself.
    expect(resolveCli('codex', { Path: folder }, 'win32')).toBeNull()
    const nodes = join(dir, 'nodejs')
    mkdirSync(nodes)
    writeFileSync(join(nodes, 'node.exe'), '')
    expect(resolveCli('codex', { Path: `${folder};${nodes}` }, 'win32')).toEqual({
      file: join(nodes, 'node.exe'), before: [join(folder, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')],
    })
  })
})

// The replies below are what Claude Code 2.1 and Codex print for each HTTP status.
describe('reading a reply', () => {
  const claude = (reply: object) => () => readClaude(JSON.stringify({ is_error: true, subtype: 'success', ...reply }))
  it('says why Claude Code has no reply', () => {
    expect(claude({ api_error: 'no_credential', api_error_status: null, result: 'Not logged in' })).toThrow(expect.objectContaining({ problem: 'signIn' }))
    expect(claude({ api_error_status: 401 })).toThrow(expect.objectContaining({ problem: 'signIn' }))
    expect(claude({ api_error_status: 429 })).toThrow(expect.objectContaining({ problem: 'limit' }))
    expect(claude({ api_error_status: 500 })).toThrow(expect.objectContaining({ problem: 'failed' }))
    expect(() => readClaude('')).toThrow(expect.objectContaining({ problem: 'failed' }))
  })
  const codex = (message: string) => () => readCodex(`{"type":"turn.started"}\n${JSON.stringify({ type: 'turn.failed', error: { message } })}\n`)
  it('says why Codex has no reply', () => {
    expect(codex('unexpected status 401 Unauthorized: Incorrect API key')).toThrow(expect.objectContaining({ problem: 'signIn' }))
    expect(codex('You’ve hit your usage limit. Try again later.')).toThrow(expect.objectContaining({ problem: 'limit' }))
    // A refused sign in can quote part of the key, so none of its words are kept.
    expect(codex('401 Unauthorized: Incorrect API key provided: sk-abc')).toThrow(/^Codex needs a sign in\.$/)
    expect(codex('stream disconnected')).toThrow(expect.objectContaining({ problem: 'failed' }))
  })
  it('takes Codex’s last message from the JSON events', () => {
    const out = [
      '{"type":"thread.started","thread_id":"t"}',
      'not json',
      '{"type":"item.completed","item":{"id":"item_0","type":"reasoning","text":"thinking"}}',
      '{"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"{\\"a\\":1}"}}',
      '{"type":"turn.completed","usage":{}}',
    ].join('\n')
    expect(readCodex(out)).toEqual({ a: 1 })
    expect(() => readCodex('{"type":"turn.completed"}\n')).toThrow(/no reply/)
  })
})
