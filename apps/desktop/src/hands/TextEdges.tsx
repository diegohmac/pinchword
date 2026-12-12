import { useEffect, useState, type RefObject } from 'react'

type Props = { textRef: RefObject<HTMLDivElement | null>; content: unknown }

/** The dim arrows show where there’s more text. */
export function TextEdges({ textRef, content }: Props) {
  const [room, setRoom] = useState({ up: false, down: false })

  useEffect(() => {
    const text = textRef.current
    if (!text) return
    const update = () => setRoom((was) => {
      const { scrollTop, scrollHeight, clientHeight } = text
      const next = { up: scrollTop > 0.5, down: scrollTop + clientHeight < scrollHeight - 0.5 }
      return was.up === next.up && was.down === next.down ? was : next
    })
    const observer = new ResizeObserver(update)
    observer.observe(text)
    for (const child of text.children) observer.observe(child)
    text.addEventListener('scroll', update)
    update()
    return () => {
      observer.disconnect()
      text.removeEventListener('scroll', update)
    }
  }, [textRef, content])

  return (['up', 'down'] as const).map((edge) => room[edge] && (
    <div key={edge} className={`hm-edge hm-edge-${edge}`} aria-hidden="true">
      <span>{edge === 'up' ? '▲' : '▼'}</span>
    </div>
  ))
}
