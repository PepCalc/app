<script setup lang="ts">
import { computed } from 'vue'
import type { ComponentDose } from '@/domain/blend'
import { NASAL_SPRAYERS, sprayLabel, type NasalReading } from '@/domain/nasal'
import { formatConcentration, type DrawPlan } from '@/domain/reconstitution'
import { AMOUNT_DECIMALS, formatQuantity, roundTo, type Quantity } from '@/domain/units'
import type { CalculatorWarning } from '@/composables/useCalculator'
import EditableNumber from '@/components/common/EditableNumber.vue'

const props = defineProps<{
  plan: DrawPlan
  reading: NasalReading
  allReadings: NasalReading[]
  warnings: CalculatorWarning[]
  componentDoses: ComponentDose[]
  dose: Quantity
}>()

const sprayerId = defineModel<string>('sprayerId', { required: true })
const emit = defineEmits<{ draw: [volumeMl: number] }>()

const QUICK_SPRAYS = [1, 2, 3, 4] as const

const roundedSprays = computed(() => roundTo(props.reading.sprays, 2))
const sprayUnit = computed(() => (roundedSprays.value === 1 ? 'spray' : 'sprays'))
const concentrationText = computed(() => formatConcentration(props.plan.concentration))

const sprayerItems = NASAL_SPRAYERS.map((s) => ({ title: s.label, value: s.id }))

function commitSprays(count: number) {
  if (!(count > 0)) return
  emit('draw', count * props.reading.sprayer.mlPerSpray)
}

const activeQuickSpray = computed<number | undefined>(() => {
  if (!props.reading.isWholeSprays) return undefined
  const n = props.reading.nearestWholeSprays
  return (QUICK_SPRAYS as readonly number[]).includes(n) ? n : undefined
})
</script>

<template>
  <v-card class="nasal-result" aria-live="polite">
    <v-card-item>
      <p class="pc-eyebrow">Nasal spray</p>
      <EditableNumber
        class="nasal-result__headline pc-num"
        data-testid="nasal-headline"
        :value="roundedSprays"
        :unit="sprayUnit"
        label="Sprays"
        @commit="commitSprays"
      />
      <p class="pc-muted pc-num">
        <strong>{{ formatQuantity(reading.dosePerSpray) }} per spray</strong> ·
        {{ roundTo(plan.volumeMl, 3) }} mL for {{ formatQuantity(dose) }}
      </p>
    </v-card-item>

    <v-card-text class="pc-stack">
      <div>
        <p class="pc-label">Whole sprays</p>
        <v-chip-group
          :model-value="activeQuickSpray"
          color="primary"
          role="group"
          aria-label="Whole sprays"
        >
          <v-chip
            v-for="n in QUICK_SPRAYS"
            :key="n"
            :value="n"
            :aria-pressed="activeQuickSpray === n"
            tag="button"
            type="button"
            filter
            @click="commitSprays(n)"
          >
            {{ sprayLabel(n) }}
          </v-chip>
        </v-chip-group>
      </div>

      <v-alert
        v-for="w in warnings"
        :key="w.text"
        :type="w.tone === 'alert' ? 'error' : 'warning'"
        variant="tonal"
        density="compact"
      >
        {{ w.text }}
      </v-alert>

      <v-select v-model="sprayerId" :items="sprayerItems" label="Spray pump" />

      <dl class="nasal-result__facts">
        <div>
          <dt class="pc-faint">Concentration</dt>
          <dd class="pc-num">{{ concentrationText }}</dd>
        </div>
        <div>
          <dt class="pc-faint">Doses per bottle</dt>
          <dd class="pc-num">{{ plan.dosesPerVial }}</dd>
        </div>
        <div>
          <dt class="pc-faint">Sprays per bottle</dt>
          <dd class="pc-num">{{ reading.spraysPerBottle }}</dd>
        </div>
      </dl>

      <p class="text-body-small pc-faint">
        Priming a new pump uses a few sprays before the first dose.
      </p>

      <div v-if="componentDoses.length" class="pc-inset pa-3">
        <p class="pc-label">This dose contains</p>
        <ul class="nasal-result__components">
          <li v-for="c in componentDoses" :key="c.name" class="pc-num">
            <span>{{ c.name }}</span>
            <span>{{ roundTo(c.dose.value, AMOUNT_DECIMALS.mcg) }} mcg</span>
          </li>
        </ul>
      </div>

      <details>
        <summary class="text-label-large">On every spray pump</summary>
        <v-table density="compact" class="nasal-result__table">
          <tbody>
            <tr v-for="r in allReadings" :key="r.sprayer.id">
              <td>{{ r.sprayer.label }}</td>
              <td class="text-end pc-num">
                <template v-if="r.belowOneSpray">under 1 spray</template>
                <template v-else>
                  {{ sprayLabel(r.sprays) }} ({{ formatQuantity(r.dosePerSpray) }}/spray)
                </template>
              </td>
            </tr>
          </tbody>
        </v-table>
      </details>
    </v-card-text>
  </v-card>
</template>

<style scoped>
.nasal-result__headline {
  margin: 4px 0;
  font-family: var(--pc-font);
  font-size: clamp(3rem, 12vw, 4.5rem);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.03em;
}

.nasal-result__headline :deep(.pc-edit-num__unit) {
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: normal;
}

.nasal-result__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 12px;
  margin: 0;
}

.nasal-result__facts dt {
  font-size: 0.75rem;
  font-weight: 600;
}

.nasal-result__facts dd {
  margin: 0;
  font-weight: 600;
}

.nasal-result__components {
  list-style: none;
  padding: 0;
  margin: 0;
}

.nasal-result__components li {
  display: flex;
  justify-content: space-between;
  padding: 2px 0;
}

.nasal-result__table {
  background: transparent;
}

summary {
  cursor: pointer;
  min-height: 32px;
}
</style>
