import type { Ref } from 'react'

export function PointerDot({ ref, inactive }: { ref: Ref<HTMLDivElement>; inactive: boolean }) {
  return <div ref={ref} className="hm-pointer" hidden data-inactive={inactive || undefined} aria-hidden="true" />
}
