import { useLayoutEffect, type ComponentProps, type RefObject } from 'react'
import { formatClock, paragraphSeconds } from '../lib/duration.ts'
import { isOriginal, optionOrder, replacementFor, TONE_LABELS, type Focus } from './focusModel.ts'
import { Knob, type KnobHandle } from './Knob.tsx'
import { optionAngles } from './knob.ts'
import { LengthTargets } from './LengthTargets.tsx'
import type { HandPoint } from './pointer.ts'
import { PointTarget, usePointTargets } from './PointTarget.tsx'

export function useOptionTargets(focus: Focus | null, focusRef: RefObject<Focus | null>, preview: (selection: number | null, t: number) => void) {
  const { register, picked, point, lost, confirm, reset } = usePointTargets()
  const request = focus?.requestId
  const status = focus?.status
  useLayoutEffect(reset, [request, status, reset])

  const active = () => {
    const current = focusRef.current
    return current && current.status !== 'loading' && current.requestId === request && current.status === status ? current : null
  }

  return {
    registry: { register, picked },
    lost,
    clearPick: reset,
    point(event: HandPoint, twoHands: boolean) {
      const current = active()
      if (!current) return
      const freeze = current.status === 'ready'
        ? event.shape === 'four' || event.pinching || (current.unit.kind === 'paragraph' && twoHands)
        : current.unit.kind === 'paragraph' && (twoHands || event.shape === 'four')
      if (freeze) {
        point({ ...event, shape: null })
        return
      }
      point(event, (id, t) => {
        if (id === null) preview(null, t)
        else if (id.startsWith('choice:')) preview(Number(id.slice('choice:'.length)), t)
      })
    },
    confirm(keepCurrent: () => void) {
      const current = active()
      if (current && !confirm() && current.status === 'ready') keepCurrent()
    },
    confirmLength(keepCurrent: () => void) {
      if (active() && !confirm(id => id !== 'keep')) keepCurrent()
    },
  }
}

const FAILURE = "Couldn't get versions. Check your connection and try again. Your text is unchanged. Point at Try again and close your hand."

type FocusOptionsProps = Omit<ComponentProps<typeof LengthTargets>, 'keep'> & {
  keep: (selection?: number) => void
  knobRef: RefObject<KnobHandle | null>
  grabbed: boolean
  wpm: number
}

function optionLabel(f: Focus, selection: number, wpm: number): string {
  const original = isOriginal(f, selection)
  if (f.unit.kind === 'word') return original ? f.source.slice(f.unit.range.start, f.unit.range.end) : f.alts[selection]!
  if (f.unit.kind === 'sentence') return TONE_LABELS[selection]!
  const time = formatClock(paragraphSeconds(replacementFor(f, selection) ?? f.source, wpm))
  return original ? `${time} Original` : time
}

export function FocusOptions(props: FocusOptionsProps) {
  const { focus, targets, keep, retry, leave, knobRef, grabbed, wpm } = props
  if (focus.status === 'loading') return null

  const length = focus.unit.kind === 'paragraph'
  const failed = focus.status === 'failed'
  const order = optionOrder(focus)
  const originalIndex = order.findIndex(sel => isOriginal(focus, sel))
  const angles = optionAngles(order.length, originalIndex)
  return (
    <>
      {!length && (
        <PointTarget {...targets} targetId="leave" action={leave} className="hm-chip hm-option-corner">
          Leave without keeping
        </PointTarget>
      )}
      {failed && (
        <div className={`hm-failure${length ? ' hm-length-failure' : ''}`}>
          <p className="hm-status" role="alert">{FAILURE}</p>
          {!length && <PointTarget {...targets} targetId="retry" action={retry} className="hm-chip primary">Try again</PointTarget>}
        </div>
      )}
      {!failed && (
        <Knob ref={knobRef} targets={targets} keep={keep} grabbed={grabbed} selected={focus.sel}
          original={order[originalIndex]!} word={focus.unit.kind === 'word'}
          options={order.map((selection, index) => ({ selection, angle: angles[index]!, label: optionLabel(focus, selection, wpm) }))} />
      )}
      {length && <LengthTargets focus={focus} targets={targets} keep={() => keep()} retry={retry} leave={leave} />}
    </>
  )
}
