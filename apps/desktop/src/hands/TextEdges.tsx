import { useEffect, useState, type RefObject } from 'react'
import { scrollRoom, type Edge } from './edgeScroll.ts'

type Props = { textRef: RefObject<HTMLDivElement | null>; lit: Edge | null; content: unknown }

/** The text's top and bottom edges: faded, with an arrow where there's more that way, and lit while they scroll. */
export function TextEdges({ textRef, lit, content }: Props) {
  const [room, setRoom] = useState({ up: false, down: false })

  useEffect(() => {
    const text = textRef.current
    if (!text) return
    const update = () => setRoom((was) => {
      const next = scrollRoom(text)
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
    <div key={edge} className={`hm-edge hm-edge-${edge}`} data-lit={lit === edge ? '' : undefined} aria-hidden="true">
      <span>{edge === 'up' ? '▲' : '▼'}</span>
    </div>
  ))
}
