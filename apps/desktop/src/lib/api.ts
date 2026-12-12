import type { Tone, ToneRequest, WordsRequest } from '../../server/rewrite.ts'
import type { Direction } from './doc.ts'
import type { Variant } from './edit.ts'

import { checkSettings, DEFAULT_SETTINGS, INSTALL_PAGES, PROBLEMS, type Cli, type EngineSettings, type Problem } from './engines.ts'

export type Provider = Cli

// The settings every request is sent with. Null until it's known which CLI is installed, and then the
// request goes without any, so whoever answers it picks the one that's there.
let active: EngineSettings | null = null
export function setRequestSettings(s: EngineSettings | null) {
  active = s
}

/** Why a request got no versions, and which CLI it went to. Settings can change while the message shows. */
export class RewriteError extends Error {
  readonly problem: Problem
  readonly cli: Cli
  constructor(problem: Problem, cli: Cli, message: string) {
    super(message)
    this.problem = problem
    this.cli = cli
  }
}

async function ask<T>(path: string, body: object, key: string, signal: AbortSignal): Promise<T[]> {
  const settings = active
  // Asked only after a failure, when the installed CLI is known.
  const cli = () => (settings ?? active ?? DEFAULT_SETTINGS).cli
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings ? { ...body, settings } : body),
    signal,
  }).catch((e: unknown) => {
    throw signal.aborted ? e : new RewriteError('failed', cli(), String(e))
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  signal.throwIfAborted()
  if (res.ok && Array.isArray(data[key])) return data[key] as T[]
  const problem = PROBLEMS.find((p) => p === data.problem) ?? 'failed'
  throw new RewriteError(problem, cli(), typeof data.error === 'string' ? data.error : `HTTP ${res.status}`)
}

/** Which CLIs this computer has. */
export type Installed = Record<Cli, boolean>

/** The server's default settings, used until the writer picks their own, and which CLIs it found. */
export async function fetchSetup(): Promise<{ defaults: EngineSettings; installed: Installed | null }> {
  try {
    const res = await fetch('/api/settings')
    const body = (await res.json()) as { defaults?: unknown; installed?: Partial<Installed> }
    const { claude, codex } = body.installed ?? {}
    const installed = typeof claude === 'boolean' && typeof codex === 'boolean' ? { claude, codex } : null
    return { defaults: checkSettings(body.defaults) ?? DEFAULT_SETTINGS, installed }
  } catch {
    return { defaults: DEFAULT_SETTINGS, installed: null }
  }
}

/** Opens the CLI's official install guide in the browser. The app lets only these two addresses out. */
export function openInstallPage(cli: Cli) {
  window.open(INSTALL_PAGES[cli], '_blank', 'noopener,noreferrer')
}

/** Whether Claude's fast mode is on for this account. Asked once each time Pinchword runs. */
export async function fetchClaudeFast(): Promise<boolean> {
  try {
    const res = await fetch('/api/claude-fast', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    return ((await res.json()) as { available?: boolean }).available === true
  } catch {
    return false
  }
}

export const requestVariants = (
  body: { script: string; paragraph: string; direction: Direction; targets: { words: number }[] },
  signal: AbortSignal,
) => ask<Variant>('/api/variants', body, 'variants', signal)

export const requestWords = (body: WordsRequest, signal: AbortSignal) => ask<string>('/api/words', body, 'alternatives', signal)

export const requestTones = (body: ToneRequest, signal: AbortSignal) => ask<Tone>('/api/tone', body, 'tones', signal)

/** A new version the app has found: ready to restart into (Windows), or to download from the website (Mac). */
export type UpdateOffer = { action: 'restart' | 'download'; version: string }

/** The installed app's update, if any. `pnpm dev` and the browser have none. */
export async function fetchUpdate(): Promise<UpdateOffer | null> {
  try {
    const res = await fetch('/api/update')
    if (!res.ok) return null
    const { offer } = (await res.json()) as { offer?: UpdateOffer | null }
    return offer && (offer.action === 'restart' || offer.action === 'download') ? offer : null
  } catch {
    return null
  }
}

/** Restarts into the new version, or opens the website's download. */
export const applyUpdate = () => fetch('/api/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(() => {}, () => {})
