import type { Tone, ToneRequest, WordsRequest } from '../../server/rewrite.ts'
import type { Direction } from './doc.ts'
import type { Variant } from './edit.ts'

import { checkSettings, DEFAULT_SETTINGS, type Cli, type EngineSettings } from './engines.ts'

export type Provider = Cli

// The settings every request is sent with. The app sets them from Settings.
let active: EngineSettings | null = null
export function setRequestSettings(s: EngineSettings) {
  active = s
}
const withSettings = <T extends object>(body: T) => JSON.stringify(active ? { ...body, settings: active } : body)

/** The server's default settings, used until the writer picks their own. */
export async function fetchDefaults(): Promise<EngineSettings> {
  try {
    const res = await fetch('/api/settings')
    const body = (await res.json()) as { defaults?: unknown }
    return checkSettings(body.defaults) ?? DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

/** Whether Claude's fast mode is on for this account. Asked once per server run. */
export async function fetchClaudeFast(): Promise<boolean> {
  try {
    const res = await fetch('/api/claude-fast', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    return ((await res.json()) as { available?: boolean }).available === true
  } catch {
    return false
  }
}

export async function requestVariants(
  body: { script: string; paragraph: string; direction: Direction; targets: { words: number }[] },
  signal: AbortSignal,
): Promise<Variant[]> {
  const res = await fetch('/api/variants', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: withSettings(body),
    signal,
  })
  const data = (await res.json().catch(() => ({}))) as { variants?: Variant[]; error?: string }
  if (!res.ok || !Array.isArray(data.variants)) throw new Error(data.error || `HTTP ${res.status}`)
  return data.variants
}

export async function requestWords(body: WordsRequest, signal: AbortSignal): Promise<string[]> {
  const res = await fetch('/api/words', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: withSettings(body),
    signal,
  })
  const data = (await res.json().catch(() => ({}))) as { alternatives?: string[]; error?: string }
  if (!res.ok || !Array.isArray(data.alternatives)) throw new Error(data.error || `HTTP ${res.status}`)
  return data.alternatives
}

export async function requestTones(body: ToneRequest, signal: AbortSignal): Promise<Tone[]> {
  const res = await fetch('/api/tone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: withSettings(body),
    signal,
  })
  const data = (await res.json().catch(() => ({}))) as { tones?: Tone[]; error?: string }
  if (!res.ok || !Array.isArray(data.tones)) throw new Error(data.error || `HTTP ${res.status}`)
  return data.tones
}
