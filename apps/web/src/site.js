const modes = document.querySelectorAll('.modes button')

for (const mode of modes) {
  const panel = document.getElementById(mode.getAttribute('aria-controls'))
  const sample = panel.querySelector('mark') ?? panel.querySelector('.sample')
  const choices = panel.querySelectorAll('.choices button')

  function select(choice) {
    sample.textContent = choice.value
    for (const button of choices) button.setAttribute('aria-pressed', String(button === choice))
  }

  for (const choice of choices) choice.addEventListener('click', () => select(choice))

  mode.addEventListener('click', () => {
    if (!panel.hidden) return
    select(panel.querySelector('[data-original="true"]'))
    for (const other of modes) {
      other.setAttribute('aria-pressed', String(other === mode))
      document.getElementById(other.getAttribute('aria-controls')).hidden = other !== mode
    }
  })
}

const watchButton = document.querySelector('.watch-button')
const watchDialog = document.querySelector('#watch-dialog')
const video = watchDialog.querySelector('video')

function openWatchDialog(play = false) {
  if (watchDialog.open) return
  video.src = video.dataset.src
  watchDialog.showModal()
  if (play) video.play().catch(() => {})
}

function closeWatchDialog() {
  if (!watchDialog.open) return
  video.pause()
  video.removeAttribute('src')
  video.load()
  watchDialog.close()

  if (location.hash === '#watch') {
    // Undo our own history entry. A README visitor may have come straight to #watch.
    if (history.state?.watch) history.back()
    else history.replaceState(history.state, '', location.pathname + location.search)
    watchButton.focus({ preventScroll: true })
  }
}

function syncWatchDialog() {
  if (location.hash === '#watch') openWatchDialog()
  else closeWatchDialog()
}

watchButton.addEventListener('click', () => {
  if (location.hash !== '#watch') history.pushState({ watch: true }, '', '#watch')
  openWatchDialog(true)
})
watchDialog.querySelector('.watch-close').addEventListener('click', closeWatchDialog)
watchDialog.addEventListener('cancel', event => {
  event.preventDefault()
  closeWatchDialog()
})

let pressedBackdrop = false
watchDialog.addEventListener('pointerdown', event => {
  pressedBackdrop = event.target === watchDialog
})
watchDialog.addEventListener('click', event => {
  if (pressedBackdrop && event.target === watchDialog) closeWatchDialog()
  pressedBackdrop = false
})

window.addEventListener('hashchange', syncWatchDialog)
syncWatchDialog()
