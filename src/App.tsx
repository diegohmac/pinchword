import { useCallback, useEffect, useRef, useState } from 'react'
import { HandsMode } from './hands/HandsMode.tsx'
import { StartScreen } from './components/StartScreen.tsx'
import { fetchClaudeFast, fetchDefaults, setRequestSettings } from './lib/api.ts'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type EngineSettings } from './lib/engines.ts'
import { SettingsPanel } from './components/SettingsPanel.tsx'
import { joinScript, loadDraft, saveDraft, splitScript, type Draft } from './lib/doc.ts'
import { DEFAULT_WPM } from './lib/duration.ts'

export function App() {
  // Model settings: the writer's own once they pick any, otherwise the server's defaults.
  const [settings, setSettingsState] = useState<EngineSettings>(() => loadSettings() ?? DEFAULT_SETTINGS)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [claudeFast, setClaudeFast] = useState<boolean | null>(null)
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft())
  // A saved script opens straight into the camera mode; the paste screen is for a new one or a fix.
  const [screen, setScreen] = useState<'start' | 'hands'>(() => (loadDraft() ? 'hands' : 'start'))

  const draftRef = useRef(draft)
  draftRef.current = draft
  const explainedRef = useRef(false)

  useEffect(() => {
    if (!loadSettings()) void fetchDefaults().then(setSettingsState)
  }, [])
  setRequestSettings(settings)
  const changeSettings = useCallback((s: EngineSettings) => {
    setSettingsState(s)
    saveSettings(s)
  }, [])
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  // Ask once whether Claude's fast mode is on for this account, when it could matter.
  useEffect(() => {
    if (settingsOpen && settings.cli === 'claude' && claudeFast === null) void fetchClaudeFast().then(setClaudeFast)
  }, [settingsOpen, settings.cli, claudeFast])
  useEffect(() => {
    if (draft) saveDraft(draft)
  }, [draft])

  const setParagraphText = (id: string, text: string) =>
    setDraft((d) => (d ? { ...d, paragraphs: d.paragraphs.map((p) => (p.id === id ? { ...p, text } : p)) } : d))

  // A change kept in the camera mode. It only applies if the paragraph still reads as it did.
  const keep = useCallback((paragraphId: string, before: string, after: string) => {
    const p = draftRef.current?.paragraphs.find((x) => x.id === paragraphId)
    if (!p || p.text !== before || before === after) return
    setParagraphText(paragraphId, after)
  }, [])

  const backToScript = useCallback(() => setScreen('start'), [])
  const markExplained = useCallback(() => {
    explainedRef.current = true
  }, [])

  return (
    <div className="app">
      {screen === 'start' || !draft ? (
        <StartScreen
          provider={settings.cli}
          initialText={draft ? joinScript(draft.paragraphs) : ''}
          initialGoal={draft?.goalSeconds ?? null}
          onStart={(text, goalSeconds) => {
            setDraft({ paragraphs: splitScript(text), goalSeconds, wpm: draft?.wpm ?? DEFAULT_WPM })
            setScreen('hands')
          }}
        />
      ) : (
        <HandsMode
          draft={draft}
          explained={explainedRef.current}
          onExplained={markExplained}
          onKeep={keep}
          onExit={backToScript}
          onOpenSettings={() => setSettingsOpen(true)}
          settingsOpen={settingsOpen}
        />
      )}
      {settingsOpen && <SettingsPanel settings={settings} claudeFast={claudeFast} onChange={changeSettings} onClose={closeSettings} />}
    </div>
  )
}
