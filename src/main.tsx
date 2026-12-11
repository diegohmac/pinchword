import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles.css'

// The installed app stops by itself once no tab has said this for ten minutes.
if (!import.meta.env.DEV) {
  const stillOpen = () => void fetch('/api/still-open', { method: 'POST' }).catch(() => {})
  stillOpen()
  setInterval(stillOpen, 60_000)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
