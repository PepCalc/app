<script setup lang="ts">
import { computed, ref } from 'vue'
import { VCard, VCardItem, VCardText } from 'vuetify/components'
import { syringeCatalog } from '@/data'
import type { useCalculator } from '@/composables/useCalculator'
import { NASAL_SPRAYERS } from '@/domain/nasal'
import { formatConcentration } from '@/domain/reconstitution'
import { scaleParts } from '@/domain/syringe'
import { AMOUNT_DECIMALS, formatQuantity, roundTo } from '@/domain/units'
import { useSettingsStore } from '@/stores/settings'
import SyringeGraphic from '@/components/calculator/SyringeGraphic.vue'

const props = withDefaults(
  defineProps<{
    calc: ReturnType<typeof useCalculator>
    /** Render as a flat inset panel when embedded inside an expandable parent card. */
    flat?: boolean
  }>(),
  { flat: false },
)

const settings = useSettingsStore()

const syringeItems = syringeCatalog.syringes.map((s) => ({ title: s.label, value: s.id }))
const sprayerItems = NASAL_SPRAYERS.map((s) => ({ title: s.label, value: s.id }))

const dismissedSuggestionId = ref<string | null>(null)
const suggestion = computed(() =>
  props.calc.betterSyringe.value &&
  props.calc.betterSyringe.value.id !== dismissedSuggestionId.value
    ? props.calc.betterSyringe.value
    : null,
)

const injectableHeadline = computed(() =>
  props.calc.reading.value ? scaleParts(props.calc.reading.value) : null,
)

const nasalSpraysRounded = computed(() =>
  props.calc.nasalReading.value ? roundTo(props.calc.nasalReading.value.sprays, 2) : null,
)

const nasalSprayUnit = computed(() => (nasalSpraysRounded.value === 1 ? 'spray' : 'sprays'))

const concentrationText = computed(() => {
  const c = props.calc.plan.value?.concentration ?? props.calc.concentration.value
  return c ? formatConcentration(c) : null
})

const estDosesText = computed(() => {
  const p = props.calc.plan.value
  if (!p) return null
  return p.dosesPerVial >= 1 ? `~${Math.floor(p.dosesPerVial + 1e-9)}` : String(p.dosesPerVial)
})
</script>

<template>
  <component
    :is="flat ? 'div' : VCard"
    :class="['rough-estimate', { 'pc-inset pa-4 pc-stack': flat }]"
    aria-live="polite"
    data-testid="rough-draw-estimate"
  >
    <template
      v-if="
        calc.state.route !== 'nasal' &&
        calc.plan.value &&
        calc.reading.value &&
        calc.dose.value &&
        injectableHeadline
      "
    >
      <component :is="flat ? 'div' : VCardItem">
        <p class="pc-eyebrow">Rough estimate</p>
        <p class="rough-estimate__headline pc-num" data-testid="rough-estimate-headline">
          ~{{ injectableHeadline.value }}
          <span class="rough-estimate__unit">{{ injectableHeadline.unit }}</span>
        </p>
        <p class="pc-muted pc-num">
          About <strong>{{ roundTo(calc.plan.value.volumeMl, 3) }} mL</strong> for
          {{ formatQuantity(calc.dose.value) }} on a {{ calc.reading.value.syringe.label }}
        </p>
      </component>

      <component :is="flat ? 'div' : VCardText" class="pc-stack">
        <SyringeGraphic
          :syringe="calc.reading.value.syringe"
          :volume-ml="calc.plan.value.volumeMl"
          :solution-color="calc.solutionColor.value"
          :realistic="settings.realisticSyringe"
          :detail="formatQuantity(calc.dose.value)"
          :adjustable="false"
        />

        <v-alert
          v-for="w in calc.warnings.value"
          :key="w.text"
          :type="w.tone === 'alert' ? 'error' : 'warning'"
          variant="tonal"
          density="compact"
        >
          {{ w.text }}
        </v-alert>

        <v-alert v-if="suggestion" type="info" variant="tonal" density="compact">
          <div class="pc-stack pc-stack--tight">
            <span>A {{ suggestion.label }} has finer marks for this draw.</span>
            <div class="pc-actions">
              <v-btn variant="text" @click="dismissedSuggestionId = suggestion.id">Dismiss</v-btn>
              <v-btn variant="tonal" color="info" @click="calc.actions.setSyringeId(suggestion.id)">
                Use it
              </v-btn>
            </div>
          </div>
        </v-alert>

        <v-select
          :model-value="calc.state.syringeId"
          :items="syringeItems"
          label="Syringe"
          @update:model-value="calc.actions.setSyringeId($event as string)"
        />

        <dl class="rough-estimate__facts">
          <div v-if="concentrationText">
            <dt class="pc-faint">Concentration</dt>
            <dd class="pc-num">{{ concentrationText }}</dd>
          </div>
          <div v-if="estDosesText">
            <dt class="pc-faint">Est. doses in vial</dt>
            <dd class="pc-num">{{ estDosesText }}</dd>
          </div>
        </dl>

        <div v-if="calc.componentDoses.value.length" class="pc-inset pa-3">
          <p class="pc-label">This dose contains</p>
          <ul class="rough-estimate__components">
            <li v-for="c in calc.componentDoses.value" :key="c.name" class="pc-num">
              <span>{{ c.name }}</span>
              <span>{{ roundTo(c.dose.value, AMOUNT_DECIMALS.mcg) }} mcg</span>
            </li>
          </ul>
        </div>

        <p class="text-body-small pc-faint">
          Rough guide while mixing. Open Calculator for exact draws.
        </p>
      </component>
    </template>

    <template
      v-else-if="
        calc.state.route === 'nasal' &&
        calc.plan.value &&
        calc.nasalReading.value &&
        calc.dose.value &&
        nasalSpraysRounded !== null
      "
    >
      <component :is="flat ? 'div' : VCardItem">
        <p class="pc-eyebrow">Rough estimate · Nasal spray</p>
        <p class="rough-estimate__headline pc-num" data-testid="rough-estimate-headline">
          ~{{ nasalSpraysRounded }}
          <span class="rough-estimate__unit">{{ nasalSprayUnit }}</span>
        </p>
        <p class="pc-muted pc-num">
          <strong>{{ formatQuantity(calc.nasalReading.value.dosePerSpray) }} per spray</strong> ·
          about {{ roundTo(calc.plan.value.volumeMl, 3) }} mL for
          {{ formatQuantity(calc.dose.value) }}
        </p>
      </component>

      <component :is="flat ? 'div' : VCardText" class="pc-stack">
        <v-alert
          v-for="w in calc.warnings.value"
          :key="w.text"
          :type="w.tone === 'alert' ? 'error' : 'warning'"
          variant="tonal"
          density="compact"
        >
          {{ w.text }}
        </v-alert>

        <v-select
          :model-value="calc.state.sprayerId"
          :items="sprayerItems"
          label="Spray pump"
          @update:model-value="calc.actions.setSprayerId($event as string)"
        />

        <dl class="rough-estimate__facts">
          <div v-if="concentrationText">
            <dt class="pc-faint">Concentration</dt>
            <dd class="pc-num">{{ concentrationText }}</dd>
          </div>
          <div v-if="estDosesText">
            <dt class="pc-faint">Est. doses in bottle</dt>
            <dd class="pc-num">{{ estDosesText }}</dd>
          </div>
          <div>
            <dt class="pc-faint">Sprays per bottle</dt>
            <dd class="pc-num">{{ calc.nasalReading.value.spraysPerBottle }}</dd>
          </div>
        </dl>

        <div v-if="calc.componentDoses.value.length" class="pc-inset pa-3">
          <p class="pc-label">This dose contains</p>
          <ul class="rough-estimate__components">
            <li v-for="c in calc.componentDoses.value" :key="c.name" class="pc-num">
              <span>{{ c.name }}</span>
              <span>{{ roundTo(c.dose.value, AMOUNT_DECIMALS.mcg) }} mcg</span>
            </li>
          </ul>
        </div>

        <p class="text-body-small pc-faint">
          Rough guide while mixing. Open Calculator for exact draws.
        </p>
      </component>
    </template>

    <template v-else-if="concentrationText && !calc.error.value">
      <component :is="flat ? 'div' : VCardItem">
        <p class="pc-eyebrow">Rough estimate</p>
      </component>
      <component :is="flat ? 'div' : VCardText" class="pc-stack">
        <dl class="rough-estimate__facts">
          <div>
            <dt class="pc-faint">Concentration</dt>
            <dd class="pc-num">{{ concentrationText }}</dd>
          </div>
        </dl>
        <p class="pc-muted">
          Enter a usual dose to preview a rough syringe draw and doses per vial.
        </p>
      </component>
    </template>

    <template v-else>
      <component :is="flat ? 'div' : VCardItem">
        <p class="pc-eyebrow">Rough estimate</p>
      </component>
      <component :is="flat ? 'div' : VCardText" class="pc-muted">
        <template v-if="calc.error.value">{{ calc.error.value }}</template>
        <template v-else>
          Enter the vial amount and water to preview concentration and a rough draw.
        </template>
      </component>
    </template>
  </component>
</template>

<style scoped>
.rough-estimate__headline {
  margin: 4px 0;
  font-family: var(--pc-font);
  font-size: clamp(2.5rem, 10vw, 3.5rem);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.03em;
}

.rough-estimate__unit {
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: normal;
}

.rough-estimate__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 12px;
  margin: 0;
}

.rough-estimate__facts dt {
  font-size: 0.75rem;
  font-weight: 600;
}

.rough-estimate__facts dd {
  margin: 0;
  font-weight: 600;
}

.rough-estimate__components {
  list-style: none;
  padding: 0;
  margin: 0;
}

.rough-estimate__components li {
  display: flex;
  justify-content: space-between;
  padding: 2px 0;
}
</style>
