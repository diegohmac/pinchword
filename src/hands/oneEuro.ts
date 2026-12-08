export const ONE_EURO_MIN_CUTOFF = 1.2
export const ONE_EURO_BETA = 2
export const ONE_EURO_D_CUTOFF = 1.0

function smoothing(cutoff: number, seconds: number): number {
  const rate = 2 * Math.PI * cutoff * seconds
  return rate / (rate + 1)
}

/** One axis in viewport fractions. Timestamps are in milliseconds. */
export class OneEuro {
  private last: { t: number; raw: number; filtered: number; derivative: number } | null = null

  update(value: number, t: number): number {
    const last = this.last
    if (!last) {
      this.last = { t, raw: value, filtered: value, derivative: 0 }
      return value
    }
    if (t <= last.t) return last.filtered

    const seconds = (t - last.t) / 1000
    const velocity = (value - last.raw) / seconds
    const derivative = last.derivative + smoothing(ONE_EURO_D_CUTOFF, seconds) * (velocity - last.derivative)
    const cutoff = ONE_EURO_MIN_CUTOFF + ONE_EURO_BETA * Math.abs(derivative)
    const filtered = last.filtered + smoothing(cutoff, seconds) * (value - last.filtered)
    this.last = { t, raw: value, filtered, derivative }
    return filtered
  }

  reset(): void {
    this.last = null
  }
}
