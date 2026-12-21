<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { BMI_BANDS, BMI_SOURCE } from '@/domain/body'
import { doseBands } from '@/domain/doseBands'
import {
  decimalsFor,
  fromA1cPercent,
  fromMgDl,
  GLUCOSE_CONTEXT_LABELS,
  GLUCOSE_UNIT_SOURCES,
} from '@/domain/glucose'
import { fromKg } from '@/domain/bodyUnits'
import { spreadEvenly, valueAt } from '@/domain/photos'
import { RANGES, rangeWindow, type Range } from '@/domain/range'
import { useJournalStore } from '@/stores/journal'
import { usePhotosStore } from '@/stores/photos'
import { useChartColors } from '@/composables/useChartColors'
import { useDoseBands } from '@/composables/useDoseBands'
import { useNow } from '@/composables/useNow'
import { usePhotoPins } from '@/composables/usePhotoPins'
import { useWeightSummary } from '@/composables/useWeightSummary'
import { useLogStore } from '@/stores/log'
import { useSettingsStore } from '@/stores/settings'
import { useBodyMetrics } from '@/composables/useBodyMetrics'
import { toEpochMs } from '@/services/time'
import { mdiImageOutline, mdiNeedle, mdiShareVariantOutline } from '@/plugins/icons'
import MoreInfo from '@/components/common/MoreInfo.vue'
import SourceList from '@/components/common/SourceList.vue'
import BodyChart from './BodyChart.vue'
import DoseRanges from './DoseRanges.vue'
import ShareTrendDialog from '@/components/share/ShareTrendDialog.vue'

/**
 * Every body measure over time in one card: weight, BMI, HbA1c, glucose, blood pressure and
 * resting heart rate. Glucose draws fasting readings as the line and readings from other times
 * of day as separate points, since they are not comparable with each other. Blood pressure
 * draws systolic as the line and diastolic as a dashed line below it. Whatever is shown can be
 * shared as an image. Progress photos pin to the weight line, and doses colour the weight and
 * BMI lines by strength with callout pills at each change.
 */
type TrendMeasure = 'weight' | 'bmi' | 'a1c' | 'glucose' | 'cgm' | 'bp' | 'hr'

const journal = useJournalStore()
const settings = useSettingsStore()
const body = useBodyMetrics()
const now = useNow()
const { goalKg } = useWeightSummary()
const labelId = useId()
const rangeLabelId = useId()
const pickId = useId()
const shareOpen = ref(false)

const a1c = computed(() => journal.glucose.filter((g) => g.kind === 'a1c'))
const glucose = computed(() => journal.glucose.filter((g) => g.kind === 'glucose'))
const monitorDays = computed(() => journal.glucose.flatMap((g) => (g.kind === 'daily' ? [g] : [])))
const pressure = computed(() => journal.vitals.flatMap((v) => (v.kind === 'bp' ? [v] : [])))
const heartRate = computed(() => journal.vitals.flatMap((v) => (v.kind === 'hr' ? [v] : [])))

const MEASURES = computed(() =>
  (
    [
      { value: 'weight', label: 'Weight', on: journal.weights.length > 0 },
      { value: 'bmi', label: 'BMI', on: body.bmiSeries.value.length > 0 },
      { value: 'a1c', label: 'HbA1c', on: a1c.value.length > 0 },
      { value: 'glucose', label: 'Glucose', on: glucose.value.length > 0 },
      { value: 'cgm', label: 'CGM', on: monitorDays.value.length > 0 },
      { value: 'bp', label: 'Blood pressure', on: pressure.value.length > 0 },
      { value: 'hr', label: 'Resting heart rate', on: heartRate.value.length > 0 },
    ] as const
  ).filter((m) => m.on),
)

const mode = ref<TrendMeasure>('weight')
// Fall back to the first measure with data when the chosen one has none (a deleted reading).
watch(
  MEASURES,
  (list) => {
    if (list.length && !list.some((m) => m.value === mode.value)) mode.value = list[0]!.value
  },
  { immediate: true },
)

const TITLES: Record<TrendMeasure, string> = {
  weight: 'Weight',
  bmi: 'Body mass index',
  a1c: 'HbA1c',
  glucose: 'Glucose',
  cgm: 'Glucose monitor',
  bp: 'Blood pressure',
  hr: 'Resting heart rate',
}

/** Band edges near the user's own values, so the axis is not stretched to far-off lines. */
const bmiGuides = computed(() => {
  if (!body.bmiSeries.value.length) return []
  const values = body.bmiSeries.value.map((p) => p.value)
  const lo = Math.min(...values) - 4
  const hi = Math.max(...values) + 4
  return BMI_BANDS.filter((b) => b.from > 0 && b.from >= lo && b.from <= hi).map((b) => ({
    value: b.from,
    label: `${b.from}`,
  }))
})

const oldestFirst = <T extends { at: number }>(list: T[]) => [...list].sort((a, b) => a.at - b.at)

/** What the chart draws for the chosen measure, in the user's display units. */
const chart = computed(() => {
  switch (mode.value) {
    case 'bmi':
      return {
        points: body.bmiSeries.value,
        unitLabel: '',
        measure: 'BMI',
        decimals: 1,
        guides: bmiGuides.value,
      }
    case 'a1c':
      return {
        points: oldestFirst(
          a1c.value.map((g) => ({
            at: toEpochMs(g.measuredAt),
            value: fromA1cPercent(g.value, settings.a1cUnit),
          })),
        ),
        unitLabel: settings.a1cUnit,
        measure: 'HbA1c',
        decimals: decimalsFor(settings.a1cUnit),
        guides: [],
      }
    case 'glucose': {
      const toPoint = (g: (typeof glucose.value)[number]) => ({
        at: toEpochMs(g.measuredAt),
        value: fromMgDl(g.value, settings.glucoseUnit),
        note: g.kind === 'glucose' ? GLUCOSE_CONTEXT_LABELS[g.context] : undefined,
      })
      const fasting = glucose.value.filter((g) => g.kind === 'glucose' && g.context === 'fasting')
      const other = glucose.value.filter((g) => g.kind === 'glucose' && g.context !== 'fasting')
      return {
        points: oldestFirst(fasting.map(toPoint)),
        secondary: other.length
          ? { name: 'Other times', points: oldestFirst(other.map(toPoint)) }
          : undefined,
        unitLabel: settings.glucoseUnit,
        measure: 'Fasting glucose',
        decimals: decimalsFor(settings.glucoseUnit),
        guides: [],
      }
    }
    case 'cgm': {
      const at = (g: (typeof monitorDays.value)[number]) => toEpochMs(g.measuredAt)
      const shown = (mgDl: number) => fromMgDl(mgDl, settings.glucoseUnit)
      return {
        points: oldestFirst(monitorDays.value.map((g) => ({ at: at(g), value: shown(g.value) }))),
        secondary: {
          name: 'Median',
          joined: true,
          points: oldestFirst(
            monitorDays.value.map((g) => ({ at: at(g), value: shown(g.median) })),
          ),
        },
        unitLabel: settings.glucoseUnit,
        measure: 'Daily average',
        decimals: decimalsFor(settings.glucoseUnit),
        guides: [],
      }
    }
    case 'bp': {
      const at = (v: (typeof pressure.value)[number]) => toEpochMs(v.measuredAt)
      return {
        points: oldestFirst(pressure.value.map((v) => ({ at: at(v), value: v.systolic }))),
        secondary: {
          name: 'Diastolic',
          joined: true,
          points: oldestFirst(pressure.value.map((v) => ({ at: at(v), value: v.diastolic }))),
        },
        unitLabel: 'mmHg',
        measure: 'Systolic',
        decimals: 0,
        guides: [],
      }
    }
    case 'hr':
      return {
        points: oldestFirst(
          heartRate.value.map((v) => ({ at: toEpochMs(v.measuredAt), value: v.bpm })),
        ),
        unitLabel: 'bpm',
        measure: 'Resting heart rate',
        decimals: 0,
        guides: [],
      }
    default: {
      const goal = goalKg.value
      return {
        points: oldestFirst(
          journal.weights.map((w) => ({
            at: toEpochMs(w.measuredAt),
            value: fromKg(w.kg, settings.weightUnit),
          })),
        ),
        unitLabel: settings.weightUnit,
        measure: 'Weight',
        decimals: 1,
        guides: goal ? [{ value: fromKg(goal, settings.weightUnit), label: 'Goal' }] : [],
      }
    }
  }
})

const photosStore = usePhotosStore()
const log = useLogStore()
const { colors } = useChartColors()
const showPhotos = ref(true)

/** A phone-width chart fits about this many pins before they hide each other. */
const MAX_PINS = 7

/** Photos taken within the weigh-ins' span, thinned evenly, each at the line's height then. */
const pinned = computed(() => {
  if (mode.value !== 'weight') return []
  const line = chart.value.points
  const onLine = [...photosStore.photos]
    .reverse()
    .map((p) => ({
      id: p.id,
      at: toEpochMs(p.takenAt),
      value: valueAt(line, toEpochMs(p.takenAt)),
    }))
    .filter((p): p is { id: string; at: number; value: number } => p.value !== null)
  return spreadEvenly(onLine, MAX_PINS)
})
const canPin = computed(() => pinned.value.length > 0)

const { pins } = usePhotoPins(
  () => pinned.value.map((p) => p.id),
  () => ({ surface: colors.value.surface, text: colors.value.text }),
)

const chartPhotos = computed(() =>
  showPhotos.value
    ? pinned.value.flatMap((p) => (pins.value[p.id] ? [{ ...p, symbol: pins.value[p.id]! }] : []))
    : [],
)

function openPhoto(id: string) {
  log.edit({ kind: 'photo', id })
}

const { candidates, marked, pick, doses: doseInputs, rangeNotes } = useDoseBands()
const showDoses = ref(true)
const isDoseMeasure = computed(() => mode.value === 'weight' || mode.value === 'bmi')
const bands = computed(() =>
  isDoseMeasure.value ? doseBands(doseInputs.value, chart.value.points) : null,
)
const hasShots = computed(() => (bands.value?.shots.length ?? 0) > 0)
const canDoses = computed(() => isDoseMeasure.value && (hasShots.value || pick.value))
const chartDoses = computed(() =>
  showDoses.value && hasShots.value ? (bands.value ?? undefined) : undefined,
)
/** Range notes for the medicines on the line in view. */
const shownRanges = computed(() => {
  const keys = new Set(chartDoses.value?.legend.map((l) => l.key))
  return rangeNotes.value.filter((n) => keys.has(n.key))
})

const convertedUnits = computed(
  () =>
    (mode.value === 'a1c' && settings.a1cUnit !== '%') ||
    ((mode.value === 'glucose' || mode.value === 'cgm') && settings.glucoseUnit !== 'mg/dL'),
)

const hasMore = computed(
  () => !!chartDoses.value || mode.value === 'bmi' || mode.value === 'cgm' || convertedUnits.value,
)

const range = ref<Range | null>('All')
const chartWindow = ref<{ start: number; end: number } | null>(null)

watch(mode, () => {
  range.value = 'All'
  chartWindow.value = null
})

watch(now, (t) => {
  if (range.value) chartWindow.value = rangeWindow(range.value, t)
})

function selectRange(next: Range) {
  range.value = next
  chartWindow.value = rangeWindow(next, now.value)
}

function onWindowUpdate(next: { start: number; end: number } | null) {
  chartWindow.value = next
  if (range.value === null) return
  const current = rangeWindow(range.value, now.value)
  const same =
    next === null && current === null
      ? true
      : next !== null &&
        current !== null &&
        next.start === current.start &&
        next.end === current.end
  if (!same) range.value = null
}

const nothingInRange = computed(() => {
  const w = chartWindow.value
  if (!w) return false
  const inRange = (p: { at: number }) => p.at >= w.start && p.at <= w.end
  return (
    !chart.value.points.some(inRange) && !(chart.value.secondary?.points.some(inRange) ?? false)
  )
})
</script>

<template>
  <v-card v-if="MEASURES.length">
    <v-card-item>
      <p class="pc-eyebrow">Trend</p>
      <v-card-title>{{ TITLES[mode] }}</v-card-title>
      <template #append>
        <v-btn
          :icon="mdiShareVariantOutline"
          variant="text"
          :aria-label="`Share ${TITLES[mode].toLowerCase()} as an image`"
          @click="shareOpen = true"
        />
      </template>
    </v-card-item>
    <v-card-text class="pc-stack">
      <div v-if="MEASURES.length > 1" class="trend-measures">
        <p :id="labelId" class="d-sr-only">Measure</p>
        <v-chip-group
          v-model="mode"
          role="group"
          mandatory
          selected-class="trend-measure--active"
          :aria-labelledby="labelId"
        >
          <v-chip
            v-for="m in MEASURES"
            :key="m.value"
            :value="m.value"
            :aria-pressed="mode === m.value"
            tag="button"
            variant="outlined"
          >
            {{ m.label }}
          </v-chip>
        </v-chip-group>
      </div>
      <div class="trend-range-bar">
        <p :id="rangeLabelId" class="d-sr-only">Range</p>
        <div role="group" :aria-labelledby="rangeLabelId" class="trend-segments">
          <button
            v-for="r in RANGES"
            :key="r"
            type="button"
            class="trend-segment"
            :class="{ 'trend-segment--active': range === r }"
            :aria-pressed="range === r"
            @click="selectRange(r)"
          >
            {{ r }}
          </button>
        </div>
      </div>
      <div v-if="canPin || canDoses" class="trend-toggles">
        <v-btn
          v-if="canPin"
          size="small"
          :prepend-icon="mdiImageOutline"
          :variant="showPhotos ? 'tonal' : 'outlined'"
          :aria-pressed="showPhotos"
          @click="showPhotos = !showPhotos"
        >
          Photos
        </v-btn>
        <v-btn
          v-if="canDoses"
          size="small"
          :prepend-icon="mdiNeedle"
          :variant="showDoses ? 'tonal' : 'outlined'"
          :aria-pressed="showDoses"
          @click="showDoses = !showDoses"
        >
          Doses
        </v-btn>
      </div>
      <div v-if="isDoseMeasure && showDoses && pick">
        <p :id="pickId" class="pc-label">Doses of</p>
        <v-chip-group v-model="marked" role="group" mandatory column :aria-labelledby="pickId">
          <v-chip
            v-for="c in candidates"
            :key="c.key"
            :value="c.key"
            :aria-pressed="marked === c.key"
            tag="button"
            filter
            variant="outlined"
          >
            {{ c.label }}
          </v-chip>
        </v-chip-group>
      </div>
      <BodyChart
        :points="chart.points"
        :secondary="chart.secondary"
        :unit-label="chart.unitLabel"
        :measure="chart.measure"
        :decimals="chart.decimals"
        :guides="chart.guides"
        :photos="chartPhotos"
        :doses="chartDoses"
        :window="chartWindow"
        @update:window="onWindowUpdate"
        @photo="openPhoto"
      />
      <p v-if="nothingInRange" class="text-body-small pc-muted">Nothing in this range.</p>
      <p v-if="mode === 'glucose' && !chart.points.length" class="text-body-small pc-muted">
        No fasting readings yet.
      </p>
      <p v-if="mode === 'weight' && !body.heightCm.value" class="text-body-small pc-muted">
        Add your height in Settings to track BMI.
      </p>
      <MoreInfo v-if="hasMore">
        <p v-if="mode === 'cgm'" class="text-body-small pc-muted">
          One point per day from your glucose monitor: the average, and the median dashed.
        </p>
        <DoseRanges v-if="chartDoses" :notes="shownRanges" />
        <template v-if="mode === 'bmi'">
          <p class="text-body-small pc-muted">
            Dashed lines are the WHO adult bands. BMI is a screening measure and doesn't tell muscle
            from fat.
          </p>
          <SourceList flat :sources="[BMI_SOURCE]" />
        </template>
        <SourceList v-if="convertedUnits" flat :sources="GLUCOSE_UNIT_SOURCES" />
      </MoreInfo>
    </v-card-text>
    <ShareTrendDialog v-model="shareOpen" :measure="mode" :photos="pinned" :doses="doseInputs" />
  </v-card>
</template>

<style scoped>
.trend-measures {
  margin-inline: -4px;
}

.trend-measures :deep(.trend-measure--active) {
  background-color: var(--pc-brand-soft);
  border-color: var(--pc-brand);
  color: var(--pc-brand-strong);
}

.trend-segments {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 2px;
  padding: 3px;
  border-radius: var(--pc-radius-pill);
  background-color: var(--pc-surface-2);
  border: 1px solid var(--pc-divider);
}

.trend-segment {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--pc-text-2);
  font-family: var(--pc-font);
  font-size: 0.875rem;
  font-weight: 600;
  min-height: 36px;
  padding: 6px 8px;
  border-radius: var(--pc-radius-pill);
  cursor: pointer;
  transition:
    background-color var(--pc-dur-fast) var(--pc-ease-standard),
    color var(--pc-dur-fast) var(--pc-ease-standard),
    box-shadow var(--pc-dur-fast) var(--pc-ease-standard);
}

.trend-segment--active {
  background-color: var(--pc-surface);
  color: var(--pc-text-1);
  box-shadow: var(--pc-shadow-sm);
}

.trend-toggles {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
