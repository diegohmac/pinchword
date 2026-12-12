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
