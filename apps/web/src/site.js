const word = document.querySelector('mark')
const options = [...document.querySelectorAll('.strip button')]
for (const option of options) {
  option.addEventListener('click', () => {
    word.textContent = option.textContent
    for (const other of options) other.setAttribute('aria-pressed', String(other === option))
  })
}
