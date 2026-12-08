import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { aroundKnob, type KnobEnd } from './knob.ts'
import { PointTarget, type PointTargetRegistry } from './PointTarget.tsx'

const CENTER = { x: 320, y: 250 }
const TRACK_RADIUS = 150
const LABEL_RADIUS = { x: 204, y: 174 }

export type KnobHandle = {
  paint: (angle: number) => void
  shake: (end: KnobEnd) => void
}

type KnobOption = { selection: number; angle: number; label: string }
type KnobProps = {
  ref: Ref<KnobHandle>
  options: KnobOption[]
  selected: number
  original: number
  word: boolean
  grabbed: boolean
  targets: PointTargetRegistry
  keep: (selection: number) => void
}

function arc(start: number, end: number) {
  if (start === end) return ''
  const a = aroundKnob(CENTER, TRACK_RADIUS, start)
  const b = aroundKnob(CENTER, TRACK_RADIUS, end)
  return `M ${a.x} ${a.y} A ${TRACK_RADIUS} ${TRACK_RADIUS} 0 0 ${end > start ? 1 : 0} ${b.x} ${b.y}`
}

export function Knob({ ref, options, selected, original, word, grabbed, targets, keep }: KnobProps) {
  const fill = useRef<SVGPathElement>(null)
  const pointer = useRef<SVGGElement>(null)
  const leftTick = useRef<SVGLineElement>(null)
  const rightTick = useRef<SVGLineElement>(null)
  const shake = useRef<Animation | null>(null)

  function paint(angle: number) {
    fill.current?.setAttribute('d', arc(0, angle))
    pointer.current?.setAttribute('transform', `rotate(${angle * 180 / Math.PI} ${CENTER.x} ${CENTER.y})`)
  }

  useImperativeHandle(ref, () => ({
    paint,
    shake(end) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      shake.current?.cancel()
      const tick = (end === 'left' ? leftTick : rightTick).current!
      shake.current = tick.animate(
        [{ translate: '0' }, { translate: '-4px' }, { translate: '4px' }, { translate: '-2px' }, { translate: '0' }],
        { duration: 180 },
      )
    },
  }), [])

  const angle = options.find(option => option.selection === selected)!.angle
  useLayoutEffect(() => {
    if (!grabbed) paint(angle)
  }, [angle, grabbed])

  const ends = [options[0]!.angle, options[options.length - 1]!.angle]
  return (
    <div className="hm-knob" data-grabbed={grabbed || undefined}>
      <svg viewBox="0 0 640 320" aria-hidden="true">
        <path className="hm-knob-track" d={arc(ends[0]!, ends[1]!)} />
        <path className="hm-knob-fill" ref={fill} />
        {ends.map((end, index) => {
          const a = aroundKnob(CENTER, TRACK_RADIUS - 10, end)
          const b = aroundKnob(CENTER, TRACK_RADIUS + 10, end)
          return <line key={index} ref={index === 0 ? leftTick : rightTick} className="hm-knob-tick"
            x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
        })}
        <circle className="hm-knob-face" cx={CENTER.x} cy={CENTER.y} r="62" />
        <circle className="hm-knob-grip" cx={CENTER.x} cy={CENTER.y} r="50" />
        <g ref={pointer} className="hm-knob-needle">
          <line x1={CENTER.x} y1={CENTER.y} x2={CENTER.x} y2="124" />
          <circle cx={CENTER.x} cy="188" r="9" />
        </g>
      </svg>
      {options.map(({ selection, angle, label }) => {
        const position = {
          x: CENTER.x + LABEL_RADIUS.x * Math.sin(angle),
          y: CENTER.y - LABEL_RADIUS.y * Math.cos(angle),
        }
        const isOriginal = selection === original
        return (
          <PointTarget {...targets} key={selection} targetId={`choice:${selection}`}
            action={() => keep(selection)} className={word && isOriginal ? 'hm-knob-option orig' : 'hm-knob-option'}
            aria-pressed={selected === selection}
            style={{ left: `${100 * position.x / 640}%`, top: `${100 * position.y / 320}%` }}
          >
            {word && isOriginal && <span className="hm-knob-caption" aria-hidden="true">ORIGINAL</span>}
            <span className="hm-knob-label">{label}</span>
          </PointTarget>
        )
      })}
      <span className="hm-knob-grabbed" hidden={!grabbed}>grabbed</span>
    </div>
  )
}
