<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { findPeptide } from '@/data'
import { CUSTOM_PEPTIDE, useCalculator } from '@/composables/useCalculator'
import { formatConcentration } from '@/domain/reconstitution'
import { isValidRoute } from '@/domain/routes'
import { scaleParts } from '@/domain/syringe'
import { areCompatible, formatQuantity, roundTo, type AmountUnit } from '@/domain/units'
import { sameProductKey } from '@/domain/vials'
import { fromLocalInputValue, nowIso, toLocalInputValue } from '@/services/time'
import { useNotifyStore } from '@/stores/notify'
import { useProtocolsStore } from '@/stores/protocols'
import { useSettingsStore } from '@/stores/settings'
import { useShelfStore } from '@/stores/shelf'
import MoreInfo from '@/components/common/MoreInfo.vue'
import VialMixFields from '@/components/calculator/VialMixFields.vue'
import DoseFields from '@/components/calculator/DoseFields.vue'
import RoughDrawEstimate from '@/components/calculator/RoughDrawEstimate.vue'
import { mdiBookshelf, mdiChevronDown, mdiChevronLeft, mdiChevronUp } from '@/plugins/icons'

const route = useRoute()
const router = useRouter()
const settings = useSettingsStore()
const shelf = useShelfStore()
const protocols = useProtocolsStore()
const notify = useNotifyStore()

const calc = useCalculator({ syringeId: settings.defaultSyringeId })
const { state } = calc

const isMixed = ref(true)
const reconstitutedAt = ref(toLocalInputValue(nowIso()))
const notes = ref('')
const saving = ref(false)
const estimateOpen = ref(false)
const estimatePanelId = useId()

function positiveParam(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function unitParam(value: unknown): AmountUnit | null {
  return value === 'mg' || value === 'mcg' || value === 'iu' ? value : null
}

const appliedPrefill = ref<string | null>(null)

function prefillFromQuery() {
  const from = typeof route.query.from === 'string' ? route.query.from : null
  if (from) {
    if (!shelf.loaded || !protocols.loaded) return
    const key = `from:${from}`
    if (appliedPrefill.value === key) return
    appliedPrefill.value = key

    const existing = shelf.vialsOf(from)[0]
    const protocol = protocols.protocolFor(from)
    if (existing) {
      if (existing.peptideId && findPeptide(existing.peptideId)) {
        calc.actions.selectPeptide(existing.peptideId)
      } else if (
        existing.kind === 'blend' &&
        existing.components &&
        existing.components.length > 1
      ) {
        calc.actions.selectCustomBlend({ name: existing.name, components: existing.components })
      } else {
        calc.actions.selectCustom({
          name: existing.name,
          vialUnit: existing.unit,
          vialAmount: existing.amount,
        })
      }
      if (calc.availableRoutes.value.includes(existing.route)) {
        calc.actions.setRoute(existing.route)
      } else {
        state.route = existing.route
      }
      state.vialUnit = existing.unit
      state.vialAmount = existing.amount
      state.diluentMl = existing.diluentMl
      if (existing.components?.length) {
        state.components = existing.components.map((c) => ({ ...c }))
      }
      const usual = protocol?.plannedDose ?? existing.typicalDose
      if (usual && areCompatible(usual.unit, existing.unit)) {
        state.doseBy = null
        state.doseUnit = usual.unit
        state.doseValue = usual.value
      }
    } else if (findPeptide(from)) {
      calc.actions.selectPeptide(from)
    }
    return
  }

  const peptideId = typeof route.query.peptide === 'string' ? route.query.peptide : null
  if (!peptideId) return
  const key = `query:${route.fullPath}`
  if (appliedPrefill.value === key) return
  appliedPrefill.value = key

  if (peptideId === CUSTOM_PEPTIDE || findPeptide(peptideId)) {
    calc.actions.selectPeptide(peptideId)
  }
  if (state.peptideId === CUSTOM_PEPTIDE && typeof route.query.name === 'string') {
    calc.actions.setCustomName(route.query.name.trim().slice(0, 120))
  }
  if (isValidRoute(route.query.route) && calc.availableRoutes.value.includes(route.query.route)) {
    calc.actions.setRoute(route.query.route)
  }
  if (
    state.peptideId === CUSTOM_PEPTIDE &&
    (route.query.unit === 'mg' || route.query.unit === 'iu')
  ) {
    calc.actions.setVialUnit(route.query.unit)
  }
  const amount = positiveParam(route.query.amount)
  if (!calc.isBlend.value && amount !== null) {
    calc.actions.setVialAmount(amount)
  }
  const water = positiveParam(route.query.water)
  if (water !== null) {
    calc.actions.setDiluentMl(water)
  }
  const dose = positiveParam(route.query.dose)
  if (dose !== null) {
    const requestedUnit = unitParam(route.query.doseUnit)
    if (requestedUnit && calc.doseUnits.value.includes(requestedUnit)) {
      state.doseUnit = requestedUnit
    }
    state.doseBy = null
    calc.actions.setDoseValue(dose)
  }
}

watch(
  () => [route.fullPath, shelf.loaded, protocols.loaded] as const,
  () => {
    prefillFromQuery()
  },
  { immediate: true },
)

watch(
  () => settings.defaultSyringeId,
  (id) => {
    calc.actions.setSyringeId(id)
  },
)

const fromKey = computed(() => (typeof route.query.from === 'string' ? route.query.from : null))
const hasFromVials = computed(() =>
  fromKey.value ? shelf.vialsOf(fromKey.value).length > 0 : false,
)

const backRoute = computed<RouteLocationRaw>(() =>
  fromKey.value && hasFromVials.value
    ? { name: 'peptide', params: { key: fromKey.value } }
    : { name: 'stack' },
)

const backLabel = computed(() => {
  if (!fromKey.value || !hasFromVials.value) return 'Stack'
  return (
    protocols.products.find((p) => p.key === fromKey.value)?.name ??
    findPeptide(fromKey.value)?.name ??
    'Peptide'
  )
})

const selectedPeptideLabel = computed(() => {
  if (calc.peptide.value) return calc.peptide.value.name
  const custom = state.customName.trim()
  if (custom) return custom
  return calc.isBlend.value ? 'Custom blend' : 'Custom peptide'
})

const saveSummarySubtitle = computed(() => {
  if (calc.vial.value && state.diluentMl && calc.concentration.value) {
    const status = isMixed.value ? 'Mixed' : 'Unmixed'
    return `${formatQuantity(calc.vial.value)} in ${state.diluentMl} mL · ${formatConcentration(calc.concentration.value)} · ${status}`
  }
  return 'Enter the vial amount and liquid above to save.'
})

const estimateSummaryText = computed(() => {
  const plan = calc.plan.value
  const dose = calc.dose.value
  if (state.route !== 'nasal' && plan && calc.reading.value && dose) {
    const parts = scaleParts(calc.reading.value)
    const doses =
      plan.dosesPerVial >= 1
        ? `~${Math.floor(plan.dosesPerVial + 1e-9)} doses`
        : `${plan.dosesPerVial} doses`
    return `~${parts.value} ${parts.unit} (${roundTo(plan.volumeMl, 3)} mL) per ${formatQuantity(dose)} · ${doses} in vial`
  }
  if (state.route === 'nasal' && plan && calc.nasalReading.value && dose) {
    const sprays = roundTo(calc.nasalReading.value.sprays, 2)
    const unit = sprays === 1 ? 'spray' : 'sprays'
    const doses =
      plan.dosesPerVial >= 1
        ? `~${Math.floor(plan.dosesPerVial + 1e-9)} doses`
        : `${plan.dosesPerVial} doses`
    return `~${sprays} ${unit} per ${formatQuantity(dose)} · ${doses} in bottle`
  }
  if (calc.concentration.value && !calc.error.value) {
    return `${formatConcentration(calc.concentration.value)} · Open to set a usual dose and preview syringe draw`
  }
  return 'Preview concentration, syringe draw and doses per vial'
})

const canSave = computed(() => {
  if (!calc.vial.value || !state.diluentMl || state.diluentMl <= 0) return false
  if (
    calc.isBlend.value &&
    !state.components.every((c) => c.name.trim().length > 0 && c.amountMg > 0)
  ) {
    return false
  }
  if (isMixed.value && !reconstitutedAt.value) return false
  return true
})

async function saveVial() {
  if (!canSave.value || !calc.vial.value || !state.diluentMl) return
  saving.value = true
  try {
    const p = calc.peptide.value
    const vial = await shelf.addVial({
      peptideId: p?.id ?? null,
      name:
        p?.name ??
        (state.customName.trim() || (calc.isBlend.value ? 'Custom blend' : 'Custom peptide')),
      kind: calc.isBlend.value ? 'blend' : 'single',
      route: state.route,
      unit: state.vialUnit,
      amount: calc.vial.value.value,
      diluentMl: state.diluentMl,
      components: calc.isBlend.value ? state.components.map((c) => ({ ...c })) : null,
      typicalDose: calc.dose.value,
      pkOverride: null,
      reconstitutedAt: isMixed.value ? fromLocalInputValue(reconstitutedAt.value) : null,
      status: 'active',
      notes: notes.value.trim(),
    })
    notify.show(`${shelf.displayName(vial)} added to your shelf`, 'success')
    await router.replace({ name: 'peptide', params: { key: sameProductKey(vial) } })
  } catch {
    notify.show("Couldn't save. Try again.", 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="pc-page">
    <header class="mb-4">
      <v-btn :to="backRoute" variant="text" :prepend-icon="mdiChevronLeft" class="mb-2">
        {{ backLabel }}
      </v-btn>
      <p class="pc-eyebrow">New vial</p>
      <h1 class="pc-display text-headline-large">Add a vial</h1>
    </header>

    <div class="pc-stack">
      <section class="add-vial-top" aria-label="Vial details">
        <VialMixFields :calc="calc">
          <template #vial-extra>
            <v-divider />
            <MoreInfo label="Mixed date and notes">
              <v-switch v-model="isMixed" label="Already mixed" color="primary" hide-details />
              <v-text-field
                v-if="isMixed"
                v-model="reconstitutedAt"
                label="Mixed on"
                type="datetime-local"
              />
              <v-textarea v-model="notes" label="Notes (optional)" rows="2" />
            </MoreInfo>
          </template>
        </VialMixFields>
      </section>

      <v-card class="pc-card-soft" data-testid="save-vial-card">
        <v-card-text class="save-card">
          <div class="pc-stack pc-stack--tight">
            <p class="pc-eyebrow">Save to shelf</p>
            <p class="text-title-medium pc-display">{{ selectedPeptideLabel }}</p>
            <p class="text-body-small pc-muted pc-num">{{ saveSummarySubtitle }}</p>
          </div>
          <div class="save-card__actions">
            <v-btn :to="backRoute" variant="text" size="large">Cancel</v-btn>
            <v-btn
              color="primary"
              variant="flat"
              size="large"
              :prepend-icon="mdiBookshelf"
              :disabled="!canSave"
              :loading="saving"
              @click="saveVial"
            >
              Save vial to shelf
            </v-btn>
          </div>
        </v-card-text>
      </v-card>

      <v-card data-testid="estimate-section-card">
        <button
          type="button"
          class="estimate-toggle"
          :aria-expanded="estimateOpen"
          :aria-controls="estimatePanelId"
          @click="estimateOpen = !estimateOpen"
        >
          <span class="estimate-toggle__text">
            <span class="pc-eyebrow">Optional</span>
            <span class="pc-display text-title-medium">Usual dose and draw estimate</span>
            <span class="text-body-small pc-muted pc-num">{{ estimateSummaryText }}</span>
          </span>
          <v-icon :icon="estimateOpen ? mdiChevronUp : mdiChevronDown" class="pc-muted flex-none" />
        </button>

        <v-expand-transition>
          <div v-show="estimateOpen" :id="estimatePanelId">
            <v-divider />
            <v-card-text>
              <div class="estimate-grid">
                <DoseFields
                  :calc="calc"
                  eyebrow="Usual dose"
                  caption="Optional. Estimates doses per vial and previews a rough draw."
                  clearable
                  flat
                />
                <RoughDrawEstimate :calc="calc" flat />
              </div>
            </v-card-text>
          </div>
        </v-expand-transition>
      </v-card>
    </div>
  </div>
</template>

<style scoped>
.add-vial-top {
  display: grid;
  gap: 16px;
}

@media (min-width: 840px) {
  .add-vial-top {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

.save-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.save-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
}

.estimate-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.estimate-toggle__text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.estimate-grid {
  display: grid;
  gap: 16px;
}

@media (min-width: 840px) {
  .estimate-grid {
    grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    align-items: start;
  }
}
</style>
