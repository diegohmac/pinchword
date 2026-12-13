import { useCallback, useEffect, useState } from 'react'
import { HandsMode } from './hands/HandsMode.tsx'
import { fetchClaudeFast, fetchSetup, setRequestSettings, type Installed } from './lib/api.ts'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type EngineSettings } from './lib/engines.ts'
import { SettingsPanel } from './components/SettingsPanel.tsx'
import { loadDraft, replaceParagraph, saveDraft, type Draft } from './lib/doc.ts'

export function App() {
  // Model settings: the writer's own once they pick any, otherwise the server's defaults.
  const [known, setKnown] = useState<EngineSettings | null>(loadSettings)
  const settings = known ?? DEFAULT_SETTINGS
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [claudeFast, setClaudeFast] = useState<boolean | null>(null)
  // Null until the app says, and in a browser that can't.
  const [installed, setInstalled] = useState<Installed | null>(null)
  // The page opens straight into the editor, with the text from last time if there is one.
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? { text: '' })

  useEffect(() => {
    let missing = true
    const check = () => fetchSetup().then(({ defaults, installed }) => {
      // The writer may have picked their own by the time the answer is in.
      if (!loadSettings()) setKnown(defaults)
      missing = !installed || !installed.claude || !installed.codex
      setInstalled((was) => (was?.claude === installed?.claude && was?.codex === installed?.codex ? was : installed))
    })
    void check()
    // Someone who went to install a CLI comes back to the window, so look again then.
    const onFocus = () => void (missing && check())
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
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
    if (before === after) return false
    const text = replaceParagraph(draft.text, paragraphId, before, after)
    if (text === null) return false
    setDraft({ text })
    return true
  }, [draft.text])

  return (
    <div className="app">
      <HandsMode
        draft={draft}
        provider={settings.cli}
        installed={installed}
        onChange={setText}
        onKeep={keep}
        onOpenSettings={() => setSettingsOpen(true)}
        onCloseSettings={closeSettings}
        settingsOpen={settingsOpen}
      >
        {settingsOpen && <SettingsPanel settings={settings} installed={installed} claudeFast={claudeFast} onChange={changeSettings} onClose={closeSettings} />}
      </HandsMode>
    </div>
  )
}
