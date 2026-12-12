import type { Ref } from 'react'

/** The ring that follows the hand. It shrinks as thumb and fingers close (`--pinch`) and fills on the click.
 * While the hand holds the dial it's a larger ring with a mark that turns (`--turn`). */
export function PointerDot({ ref }: { ref: Ref<HTMLDivElement> }) {
  return <div ref={ref} className="hm-pointer" hidden aria-hidden="true" />
}
