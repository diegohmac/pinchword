const word = document.querySelector('mark')
const options = [...document.querySelectorAll('.strip button')]
for (const option of options) {
  option.addEventListener('click', () => {
    word.textContent = option.textContent
    for (const other of options) other.setAttribute('aria-pressed', String(other === option))
  })
}

/** The prompt as plain text, with its numbers and code marks, read from what the page shows. */
function promptText() {
  const text = (element) => [...element.childNodes]
    .map((node) => (node.nodeName === 'CODE' ? `\`${node.textContent}\`` : node.textContent)).join('')
  return [...document.querySelector('.prompt').children]
    .map((block) => (block.nodeName === 'OL' ? [...block.children].map((item, i) => `${i + 1}. ${text(item)}`).join('\n') : text(block)))
    .join('\n\n')
}

const copy = document.querySelector('.copy')
let timer
copy.addEventListener('click', async () => {
  await navigator.clipboard.writeText(promptText())
  copy.textContent = 'Copied'
  clearTimeout(timer)
  timer = setTimeout(() => (copy.textContent = 'Copy prompt'), 2000)
})
