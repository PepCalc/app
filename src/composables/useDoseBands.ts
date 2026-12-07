import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import { findPeptide } from '@/data'
import type { SourceRef } from '@/domain/catalog'
import { rangeKey, type BandDose } from '@/domain/doseBands'
import { rangesInUnit } from '@/domain/doseRanges'
import { unitLabel } from '@/domain/units'
import { useShelfStore } from '@/stores/shelf'

/** One peptide's dose ranges as the trend chart's notes list them. */
export interface RangeNote {
  key: string
  label: string
  ranges: { text: string; slot: number }[]
  sources: SourceRef[]
}

/**
 * Doses prepared for the trend chart's colour bands and callout pills. PepCalc marks one
 * peptide at a time because several peptides taken daily cannot share one line. A catalog
 * peptide's colours follow its dose ranges, converted to the unit its draws are pooled in.
 */
export function useDoseBands(): {
  /** Peptides with at least one logged draw, newest first. */
  candidates: ComputedRef<{ key: string; label: string }[]>
  /** The peptide marked on the line, or null when none has a logged draw. */
  marked: Ref<string | null>
  /** True when the user can pick between more than one peptide. */
  pick: ComputedRef<boolean>
  /** The doses to pass to `doseBands`. */
  doses: ComputedRef<BandDose[]>
  /** Dose ranges of the peptide in `doses`, if it has them, for the chart's notes. */
  rangeNotes: ComputedRef<RangeNote[]>
} {
  const shelf = useShelfStore()

  const groups = computed(() => shelf.levelGroups.filter((g) => g.doses.length > 0))
  const candidates = computed(() => groups.value.map((g) => ({ key: g.key, label: g.label })))
  const pick = computed(() => candidates.value.length > 1)
  const marked = ref<string | null>(null)

  watch(
    candidates,
    (list) => {
      if (!list.length) {
        marked.value = null
        return
      }
      if (!marked.value || !list.some((c) => c.key === marked.value)) {
        marked.value = list[0]!.key
      }
    },
    { immediate: true },
  )

  const group = computed(() => groups.value.find((g) => g.key === marked.value))
  const ranges = computed(() => {
    const own = findPeptide(group.value?.key)?.doseRanges
    const inUnit = own && group.value ? rangesInUnit(own.ranges, own.unit, group.value.unit) : null
    return own && inUnit ? { ranges: inUnit, sources: own.sources } : null
  })

  const doses = computed<BandDose[]>(() => {
    const g = group.value
    if (!g) return []
    const unit = unitLabel(g.unit)
    return g.doses.map((d) => ({
      key: g.key,
      label: g.label,
      at: d.at,
      amount: d.amount,
      unitLabel: unit,
      ranges: ranges.value?.ranges ?? null,
    }))
  })

  const rangeNotes = computed<RangeNote[]>(() => {
    const g = group.value
    const r = ranges.value
    if (!g || !r) return []
    return [
      {
        key: g.key,
        label: g.label,
        ranges: rangeKey(r.ranges, unitLabel(g.unit)),
        sources: r.sources,
      },
    ]
  })

  return { candidates, marked, pick, doses, rangeNotes }
}
