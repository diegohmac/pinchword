import { Fragment, useEffect, useRef, useState } from 'react'
import type { Range } from '../lib/segment.ts'

function markSettled(text: string, marks: readonly Range[]) {
  let end = 0
  const runs = marks.filter(mark => mark.start < text.length).map(mark => {
    const plain = text.slice(end, mark.start)
    end = mark.end
    return (
      <Fragment key={mark.start}>
        {plain}<span className="hm-tone-changed">{text.slice(mark.start, end)}</span>
      </Fragment>
    )
  })
  return <>{runs}{text.slice(end)}</>
}

/** Text that briefly scrambles into symbols and settles left to right whenever it changes. */
export function Scramble({ text, marks }: { text: string; marks?: readonly Range[] }) {
  const [shown, setShown] = useState({ settled: text, rest: '' })
  const prev = useRef(text)
  useEffect(() => {
    if (prev.current === text) return
    prev.current = text
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown({ settled: text, rest: '' })
      return
    }
    const glyphs = '#%&*+=?@^_{}[]<>/\\|~'
    const start = performance.now()
    let raf = 0
    const tick = () => {
      const p = Math.min(1, (performance.now() - start) / 450)
      const cut = Math.floor(p * text.length)
      const rest = Array.from(text.slice(cut), (c) => (/\s/.test(c) ? c : glyphs[Math.floor(Math.random() * glyphs.length)])).join('')
      setShown({ settled: text.slice(0, cut), rest })
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [text])
  return (
    <>
      {marks?.length && text.startsWith(shown.settled) ? markSettled(shown.settled, marks) : shown.settled}
      {shown.rest && <span className="hm-scramble">{shown.rest}</span>}
    </>
  )
}
