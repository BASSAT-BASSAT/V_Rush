export const MAX_SWEEP_VALUES = 9

/** Evenly spaced values; integer params stay integers (odd kernels stay odd). */
export function sweepValues(from: number, to: number, count: number, integer: boolean, oddOnly: boolean): number[] {
  const n = Math.max(2, Math.min(MAX_SWEEP_VALUES, Math.round(count)))
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    let v = from + ((to - from) * i) / (n - 1)
    if (integer) {
      v = Math.round(v)
      if (oddOnly && v % 2 === 0) v += 1
    } else {
      v = Number(v.toFixed(4))
    }
    if (!out.includes(v)) out.push(v)
  }
  return out
}
