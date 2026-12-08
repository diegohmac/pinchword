import type { Focus } from './focusModel.ts'
import { PointTarget, type PointTargetRegistry } from './PointTarget.tsx'

type LengthTargetsProps = {
  focus: Focus
  targets: PointTargetRegistry
  keep: () => void
  retry: () => void
  leave: () => void
}

export function LengthTargets({ focus, targets, keep, retry, leave }: LengthTargetsProps) {
  const failed = focus.status === 'failed'
  return (
    <div className={failed ? undefined : "hm-length-actions"}>
      <PointTarget {...targets} className="hm-chip hm-length-primary primary" targetId={failed ? 'retry' : 'keep'} action={failed ? retry : keep}>
        {failed ? 'Try again' : 'Keep'}
      </PointTarget>
      <PointTarget {...targets} className="hm-chip hm-length-leave" targetId="leave" action={leave}>
        Leave without keeping
      </PointTarget>
    </div>
  )
}
