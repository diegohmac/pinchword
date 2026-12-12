import { useCallback, useEffect, useState } from 'react'
import { HandsMode } from './hands/HandsMode.tsx'
import { fetchClaudeFast, fetchDefaults, setRequestSettings } from './lib/api.ts'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type EngineSettings } from './lib/engines.ts'
import { SettingsPanel } from './components/SettingsPanel.tsx'
import { loadDraft, replaceParagraph, saveDraft, type Draft } from './lib/doc.ts'

export function App() {
  // Model settings: the writer's own once they pick any, otherwise the server's defaults.
  const [known, setKnown] = useState<EngineSettings | null>(loadSettings)
  const settings = known ?? DEFAULT_SETTINGS
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [claudeFast, setClaudeFast] = useState<boolean | null>(null)
  // The page opens straight into the editor, with the text from last time if there is one.
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? { text: '' })

  useEffect(() => {
    if (loadSettings()) return
    // The writer may have picked their own by the time the answer is in.
    void fetchDefaults().then((defaults) => loadSettings() || setKnown(defaults))
  }, [])
  setRequestSettings(known)
  const changeSettings = useCallback((s: EngineSettings) => {
    setKnown(s)
    saveSettings(s)
  }, [])
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  // Ask once whether Claude's fast mode is on for this account, when it could matter.
  useEffect(() => {
    if (settingsOpen && settings.cli === 'claude' && claudeFast === null) void fetchClaudeFast().then(setClaudeFast)
  }, [settingsOpen, settings.cli, claudeFast])
  useEffect(() => {
    saveDraft(draft)
  }, [draft])

  const setText = useCallback((text: string) => setDraft({ text }), [])
  // A change kept with the hands. It only applies if the paragraph still reads as it did.
  const keep = useCallback((paragraphId: string, before: string, after: string) => {
    if (before === after) return
    setDraft((d) => {
      const text = replaceParagraph(d.text, paragraphId, before, after)
      return text === null ? d : { text }
    })
  }, [])

  return (
    <div className="app">
      <HandsMode
        draft={draft}
        provider={settings.cli}
        onChange={setText}
        onKeep={keep}
        onOpenSettings={() => setSettingsOpen(true)}
        onCloseSettings={closeSettings}
        settingsOpen={settingsOpen}
      >
        {settingsOpen && <SettingsPanel settings={settings} claudeFast={claudeFast} onChange={changeSettings} onClose={closeSettings} />}
      </HandsMode>
    </div>
  )
}
