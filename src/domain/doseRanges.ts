import type { DoseRange } from './doseBands'
import { areCompatible, convert, roundTo, type AmountUnit } from './units'

/**
 * A peptide's dose ranges, written in `from`, converted to `unit` (the unit its draws are pooled
 * in). Null across IU and mass: IU never converts. Rounded to drop float noise from the
 * conversion (4.9 mg is 4900 mcg, not 4900.000000000001).
 */
export function rangesInUnit(
  ranges: readonly DoseRange[],
  from: AmountUnit,
  unit: AmountUnit,
): DoseRange[] | null {
  if (!areCompatible(from, unit)) return null
  const to = (value: number) => roundTo(convert({ value, unit: from }, unit).value, 6)
  return ranges.map((r) => ({ from: to(r.from), to: to(r.to) }))
}
