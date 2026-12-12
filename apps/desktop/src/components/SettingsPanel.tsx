import { useEffect } from 'react'
import { DATA_NOTE } from '../lib/dataNote.ts'
import { openInstallPage, type Installed } from '../lib/api.ts'
import { adjustSettings, CLI_NAMES, EFFORTS, MODELS, type EngineSettings } from '../lib/engines.ts'

type Props = {
  settings: EngineSettings
  /** Which CLIs this computer has, or null when that isn't known. */
  installed: Installed | null
  /** Whether Claude's fast mode is on for this account; null while it's being checked. */
  claudeFast: boolean | null
  onChange: (s: EngineSettings) => void
  onClose: () => void
}

const SPEED_HINT = {
  claude: 'Fast works with Opus 5.5 and Fable 5.2, and needs extra usage turned on in your Claude account.',
  codex: 'Fast is 1.5 to 2 times quicker, and with most models uses more of your plan.',
}

export function SettingsPanel({ settings, installed, claudeFast, onChange, onClose }: Props) {
  const model = MODELS[settings.cli].find((m) => m.id === settings.model)
  const canFast = !!model?.fast && (settings.cli === 'codex' || claudeFast === true)
  const set = (patch: Partial<EngineSettings>) => onChange(adjustSettings(settings, patch))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const seg = <T extends string>(value: T, options: { id: T; label: string; disabled?: boolean }[], pick: (v: T) => void, label: string) => (
    <div className="segs" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          className={o.id === value ? 'on' : ''}
          disabled={o.disabled}
          onClick={() => pick(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )

  return (
    <div className="settings-panel" role="dialog" aria-label="Model settings">
      <h3>Model settings</h3>
      <div className="row">
        <span className="lbl">Write versions with</span>
        {seg(settings.cli, [{ id: 'claude', label: CLI_NAMES.claude }, { id: 'codex', label: CLI_NAMES.codex }], (cli) => set({ cli }), 'Write versions with')}
        {installed?.[settings.cli] === false && (
          <p className="hint missing">
            {CLI_NAMES[settings.cli]} isn’t installed on this computer.
            <button type="button" onClick={() => openInstallPage(settings.cli)}>Get {CLI_NAMES[settings.cli]}</button>
          </p>
        )}
      </div>
      <div className="row">
        <span className="lbl">Model</span>
        {/* Buttons, not a menu: a hand can't open the system's own menus. */}
        {seg(settings.model, MODELS[settings.cli], (model) => set({ model }), 'Model')}
      </div>
      <div className="row">
        <span className="lbl">Reasoning</span>
        {seg(settings.effort, EFFORTS, (effort) => set({ effort }), 'Reasoning')}
        <p className="hint">More reasoning can write better versions, but each one takes longer.</p>
      </div>
      <div className="row">
        <span className="lbl">Speed</span>
        {seg(
          settings.fast ? 'fast' : 'standard',
          [
            { id: 'standard', label: 'Standard' },
            { id: 'fast', label: 'Fast', disabled: !canFast },
          ],
          (v) => set({ fast: v === 'fast' }),
          'Speed',
        )}
        <p className="hint">{SPEED_HINT[settings.cli]}</p>
      </div>
      <p className="hint">{DATA_NOTE[settings.cli]}</p>
      <div className="foot">
        <p className="hint">Saved on this computer. Used from the next request.</p>
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}
