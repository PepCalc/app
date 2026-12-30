<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { findPeptide } from '@/data'
import { CUSTOM_PEPTIDE, useCalculator } from '@/composables/useCalculator'
import { useNow } from '@/composables/useNow'
import { useVialAge } from '@/composables/useVialAge'
import { useSettingsStore } from '@/stores/settings'
import { useShelfStore } from '@/stores/shelf'
import { useNotifyStore } from '@/stores/notify'
import { useProtocolsStore } from '@/stores/protocols'
import { sameProductKey } from '@/domain/vials'
import { concentrationOf, formatConcentration } from '@/domain/reconstitution'
import { isInjectableRoute, isValidRoute, ROUTE_LABELS } from '@/domain/routes'
import { areCompatible, formatQuantity, roundTo, unitLabel } from '@/domain/units'
import type { DoseEvent } from '@/domain/pk'
import { nowIso } from '@/services/time'
import MoreInfo from '@/components/common/MoreInfo.vue'
import VialMixFields from '@/components/calculator/VialMixFields.vue'
import DoseFields from '@/components/calculator/DoseFields.vue'
import DrawResult from '@/components/calculator/DrawResult.vue'
import NasalResult from '@/components/calculator/NasalResult.vue'
import PkPanel from '@/components/charts/PkPanel.vue'
import ShareDrawDialog from '@/components/share/ShareDrawDialog.vue'
import VialAgeBadge from '@/components/shelf/VialAgeBadge.vue'
import { mdiBookshelf, mdiLockOutline, mdiNeedle } from '@/plugins/icons'

const route = useRoute()
const router = useRouter()
const settings = useSettingsStore()
const shelf = useShelfStore()
const protocols = useProtocolsStore()
const notify = useNotifyStore()
const now = useNow()

const calc = useCalculator({ syringeId: settings.defaultSyringeId })
const { state } = calc

const selectedPeptideLabel = computed(() => {
  if (calc.peptide.value) return calc.peptide.value.name
  const custom = state.customName.trim()
  if (custom) return custom
  return calc.isBlend.value ? 'Custom blend' : 'Custom peptide'
})

/** A shelf vial selected with ?vial=<id>; its contents and water stay locked. */
const shelfVial = computed(() => {
  const id = route.query.vial
  return typeof id === 'string' ? shelf.vialById(id) : undefined
})

const { age: vialAge } = useVialAge(shelfVial, now)

/*
 * Load the vial's values once per vial id. Logging a draw reloads the shelf and replaces the
 * vial object; reacting to that would reset the dose the user is entering. The dose and syringe
 * start from the last draw (see startingDose).
 */
watch(
  () => shelfVial.value?.id,
  () => {
    const vial = shelfVial.value
    if (!vial) {
      if (calc.isLocked.value) calc.actions.unlockVial()
      return
    }
    const { dose, syringeId } = shelf.drawDefaultsFor(vial)
    calc.actions.loadVial({
      id: vial.id,
      peptideId: vial.peptideId,
      name: vial.name,
      route: vial.route,
      amount: vial.amount,
      unit: vial.unit,
      diluentMl: vial.diluentMl,
      components: vial.components,
      dose,
      deviceId: syringeId,
    })
  },
  { immediate: true },
)

watch(
  () => [route.query.peptide, route.query.route, shelfVial.value?.id] as const,
  ([id, routeParam, vialId]) => {
    if (vialId || typeof id !== 'string') return
    if (id === CUSTOM_PEPTIDE || findPeptide(id)) {
      calc.actions.selectPeptide(id)
      if (isValidRoute(routeParam) && calc.availableRoutes.value.includes(routeParam)) {
        calc.actions.setRoute(routeParam)
      }
    }
  },
  { immediate: true },
)

watch(
  () => settings.defaultSyringeId,
  (id) => {
    calc.actions.setSyringeId(id)
  },
)

const sharing = ref(false)

const shareName = computed(() =>
  shelfVial.value ? shelf.displayName(shelfVial.value) : selectedPeptideLabel.value,
)

const shelfDoseHint = computed(() =>
  shelfVial.value ? shelf.startingDoseHint(shelfVial.value, now.value) : null,
)

const missingInputText = computed(() => {
  const missing = calc.missingInputs.value
  if (missing.length === 1) {
    if (missing[0] === 'dose') return 'Enter a dose to see how much to draw.'
    if (missing[0] === 'water') return 'Enter the bacteriostatic water added.'
    return 'Enter the peptide amount in the vial.'
  }
  const labels = missing.map((m) => (m === 'vial' ? 'vial amount' : m))
  if (labels.length === 2) return `Enter the ${labels[0]} and ${labels[1]}.`
  return 'Enter the vial amount, water and dose.'
})

const effectiveRefDose = computed(() => {
  const vial = shelfVial.value
  if (!vial) return null
  if (calc.dose.value && areCompatible(calc.dose.value.unit, vial.unit)) return calc.dose.value
  return shelf.referenceDoseFor(vial)
})

const liveBalance = computed(() =>
  shelfVial.value ? shelf.balanceOf(shelfVial.value, effectiveRefDose.value ?? undefined) : null,
)

const remainingPct = computed(() =>
  liveBalance.value
    ? Math.min(100, Math.max(0, Math.round((1 - liveBalance.value.usedFraction) * 100)))
    : 0,
)

const meterColor = computed<'primary' | 'warning' | 'error'>(() =>
  remainingPct.value <= 10 ? 'error' : remainingPct.value <= 25 ? 'warning' : 'primary',
)

const lockedConcentrationText = computed(() => {
  const vial = shelfVial.value
  if (!vial) return ''
  return formatConcentration(
    concentrationOf({ value: vial.amount, unit: vial.unit }, vial.diluentMl),
  )
})

watch(
  () =>
    [
      shelfVial.value?.id,
      liveBalance.value?.remainingAmount,
      liveBalance.value?.remainingMl,
    ] as const,
  () => {
    const vial = shelfVial.value
    const bal = liveBalance.value
    calc.actions.setRemainingSupply(
      vial && bal
        ? { amount: bal.remainingAmount, unit: vial.unit, volumeMl: bal.remainingMl }
        : null,
    )
  },
  { immediate: true },
)

/** Logged doses of this peptide from every vial, in the dose unit being entered. */
const pooled = computed(() =>
  shelfVial.value
    ? shelf.pooledDosesFor(shelfVial.value, calc.dose.value?.unit ?? state.doseUnit)
    : { doses: [], vialCount: 0 },
)
const pooledCaption = computed(() =>
  pooled.value.vialCount > 1 ? `Includes doses from ${pooled.value.vialCount} vials.` : undefined,
)

const previewDose = computed<DoseEvent | null>(() =>
  calc.dose.value ? { at: now.value, amount: calc.dose.value.value } : null,
)

const addVialRoute = computed<RouteLocationRaw>(() => {
  const query: Record<string, string> = {
    peptide: state.peptideId,
    route: state.route,
  }
  if (state.peptideId === CUSTOM_PEPTIDE && state.customName.trim()) {
    query.name = state.customName.trim()
  }
  if (!calc.isBlend.value && state.vialAmount !== null) {
    query.amount = String(state.vialAmount)
    query.unit = state.vialUnit
  }
  if (state.diluentMl !== null) {
    query.water = String(state.diluentMl)
  }
  if (calc.dose.value) {
    query.dose = String(calc.dose.value.value)
    query.doseUnit = calc.dose.value.unit
  }
  return { name: 'add-vial', query }
})

async function logDraw() {
  const vial = shelfVial.value
  const dose = calc.dose.value
  if (!vial || !calc.plan.value || !dose) return
  const activeRoute = vial.route
  await shelf.addDraw({
    vialId: vial.id,
    takenAt: nowIso(),
    dose,
    volumeMl: calc.plan.value.volumeMl,
    syringeId: activeRoute === 'nasal' ? state.sprayerId : state.syringeId,
    route: activeRoute,
    site: isInjectableRoute(activeRoute)
      ? protocols.nextSiteFor(sameProductKey(vial), activeRoute).prefill
      : null,
    notes: '',
  })
  notify.show(`Logged ${formatQuantity(dose)} of ${shelf.displayName(vial)}`, 'success')
}

function clearShelfVial() {
  void router.replace({ name: 'calculator' })
}

/** The rest of the shelf, this peptide's other vials first. */
const otherVials = computed(() => {
  const current = shelfVial.value
  if (!current) return []
  const others = shelf.activeVials.filter((v) => v.id !== current.id)
  const key = sameProductKey(current)
  return [
    ...others.filter((v) => sameProductKey(v) === key),
    ...others.filter((v) => sameProductKey(v) !== key),
  ]
})

function vialMenuSubtitle(v: (typeof shelf.activeVials)[number]): string {
  const rem = shelf.balanceOf(v)
  return `${formatQuantity({ value: v.amount, unit: v.unit })} in ${v.diluentMl} mL · ${formatQuantity({ value: roundTo(rem.remainingAmount, 3), unit: v.unit })} left`
}

function useVial(id: string) {
  void router.replace({ name: 'calculator', query: { vial: id } })
}
</script>

<template>
  <div class="pc-page">
    <header class="mb-4">
      <p class="pc-eyebrow">Peptide calculator</p>
      <h1 class="pc-display text-headline-large">How much to draw</h1>
    </header>

    <div class="calc-layout">
      <section class="calc-inputs" aria-label="Inputs">
        <v-card v-if="shelfVial" class="pc-card-soft" data-testid="existing-vial-card">
          <v-card-item>
            <div class="calc-vial-head">
              <p class="pc-eyebrow">From your shelf · Existing vial</p>
              <div class="d-flex flex-wrap ga-1">
                <span class="pc-badge pc-badge--brand">
                  <v-icon :icon="mdiLockOutline" size="14" />
                  Locked
                </span>
                <span v-if="shelfVial.status === 'archived'" class="pc-badge">Archived</span>
              </div>
            </div>
            <v-card-title>{{ shelf.displayName(shelfVial) }}</v-card-title>
            <v-card-subtitle class="pc-num">
              {{ formatQuantity({ value: shelfVial.amount, unit: shelfVial.unit }) }} in
              {{ shelfVial.diluentMl }} mL · {{ lockedConcentrationText }}
              <template v-if="shelfVial.route !== 'subq'">
                · {{ ROUTE_LABELS[shelfVial.route] }}
              </template>
            </v-card-subtitle>
          </v-card-item>

          <v-card-text v-if="liveBalance" class="pc-stack">
            <div
              class="pc-inset pa-3 pc-stack pc-stack--tight"
              data-testid="existing-vial-remaining"
            >
              <div class="d-flex justify-space-between align-baseline flex-wrap ga-2 pc-num">
                <span>
                  <strong>
                    {{
                      formatQuantity({
                        value: roundTo(liveBalance.remainingAmount, 3),
                        unit: shelfVial.unit,
                      })
                    }}
                    left
                  </strong>
                  <span class="pc-muted">
                    of {{ formatQuantity({ value: shelfVial.amount, unit: shelfVial.unit }) }} ·
                    {{ roundTo(liveBalance.remainingMl, 2) }} mL
                  </span>
                </span>
                <span
                  v-if="liveBalance.dosesLeft !== null && effectiveRefDose"
                  class="text-body-small pc-muted"
                >
                  ~{{ liveBalance.dosesLeft }}
                  {{ liveBalance.dosesLeft === 1 ? 'dose' : 'doses' }} left at
                  {{ formatQuantity(effectiveRefDose) }}
                </span>
              </div>
              <v-progress-linear
                :model-value="remainingPct"
                :color="meterColor"
                bg-color="surface-variant"
                bg-opacity="1"
                height="8"
                rounded
                :aria-label="`${remainingPct}% remaining in vial`"
              />
              <div v-if="vialAge && vialAge.tier !== 'fresh'">
                <VialAgeBadge :age="vialAge" />
              </div>
              <v-alert
                v-if="liveBalance.overdrawn"
                type="warning"
                variant="tonal"
                density="compact"
              >
                Logged draws exceed this vial.
              </v-alert>
            </div>
          </v-card-text>

          <v-card-actions class="flex-wrap">
            <v-btn :to="{ name: 'vial', params: { id: shelfVial.id } }" variant="text">
              Open vial
            </v-btn>
            <v-menu v-if="otherVials.length">
              <template #activator="{ props: menuProps }">
                <v-btn v-bind="menuProps" variant="text">Use a different vial</v-btn>
              </template>
              <v-list>
                <v-list-item
                  v-for="v in otherVials"
                  :key="v.id"
                  :title="shelf.displayName(v)"
                  :subtitle="vialMenuSubtitle(v)"
                  @click="useVial(v.id)"
                />
              </v-list>
            </v-menu>
            <v-btn variant="text" @click="clearShelfVial">Use a different peptide</v-btn>
          </v-card-actions>
        </v-card>

        <v-card
          v-else-if="shelf.activeVials.length"
          class="pc-card-soft"
          data-testid="load-existing-vial-card"
        >
          <v-card-text class="calc-shelf-bar">
            <span class="text-body-medium">Have a mixed vial on your shelf?</span>
            <v-menu>
              <template #activator="{ props: menuProps }">
                <v-btn
                  v-bind="menuProps"
                  color="primary"
                  variant="tonal"
                  :prepend-icon="mdiBookshelf"
                >
                  Load existing vial
                </v-btn>
              </template>
              <v-list>
                <v-list-item
                  v-for="v in shelf.activeVials"
                  :key="v.id"
                  :title="shelf.displayName(v)"
                  :subtitle="vialMenuSubtitle(v)"
                  @click="useVial(v.id)"
                />
              </v-list>
            </v-menu>
          </v-card-text>
        </v-card>

        <VialMixFields :calc="calc" :locked="!!shelfVial" />

        <DoseFields
          :calc="calc"
          :eyebrow="shelfVial ? 'Dose' : '3 · Dose'"
          :hint-override="shelfDoseHint"
        />
      </section>

      <section class="calc-output" aria-label="Result">
        <NasalResult
          v-if="
            state.route === 'nasal' && calc.plan.value && calc.nasalReading.value && calc.dose.value
          "
          :sprayer-id="state.sprayerId"
          :plan="calc.plan.value"
          :reading="calc.nasalReading.value"
          :all-readings="calc.allNasalReadings.value"
          :warnings="calc.warnings.value"
          :component-doses="calc.componentDoses.value"
          :dose="calc.dose.value"
          @update:sprayer-id="calc.actions.setSprayerId($event)"
          @draw="calc.actions.setDrawMl"
        />
        <DrawResult
          v-else-if="
            state.route !== 'nasal' && calc.plan.value && calc.reading.value && calc.dose.value
          "
          :syringe-id="state.syringeId"
          :plan="calc.plan.value"
          :reading="calc.reading.value"
          :all-readings="calc.allReadings.value"
          :warnings="calc.warnings.value"
          :component-doses="calc.componentDoses.value"
          :better-syringe="calc.betterSyringe.value"
          :dose="calc.dose.value"
          :route="state.route"
          :solution-color="calc.solutionColor.value"
          @update:syringe-id="calc.actions.setSyringeId($event)"
          @share="sharing = true"
          @draw="calc.actions.setDrawMl"
        />
        <v-card v-else variant="tonal">
          <v-card-text class="pc-muted">
            <template v-if="calc.error.value">{{ calc.error.value }}</template>
            <template v-else>{{ missingInputText }}</template>
          </v-card-text>
        </v-card>

        <v-card
          v-if="calc.plan.value && calc.dose.value && shelfVial"
          class="pc-card-soft"
          data-testid="log-draw-card"
        >
          <v-card-text class="calc-action-card">
            <div class="pc-stack pc-stack--tight">
              <p class="pc-eyebrow">Log draw</p>
              <p class="text-body-medium pc-num">
                Record <strong>{{ formatQuantity(calc.dose.value) }}</strong> ({{
                  roundTo(calc.plan.value.volumeMl, 3)
                }}
                mL) from {{ shelf.displayName(shelfVial) }}.
              </p>
            </div>
            <v-btn
              color="primary"
              variant="flat"
              size="large"
              :prepend-icon="mdiNeedle"
              @click="logDraw"
            >
              Log this draw now
            </v-btn>
          </v-card-text>
        </v-card>

        <v-card
          v-else-if="!shelfVial && calc.vial.value && state.diluentMl"
          class="pc-card-soft"
          data-testid="setup-vial-card"
        >
          <v-card-text class="calc-action-card">
            <div class="pc-stack pc-stack--tight">
              <p class="pc-eyebrow">Your shelf</p>
              <p class="text-body-medium">
                Track remaining supply, schedules and draws for this mix.
              </p>
            </div>
            <v-btn
              :to="addVialRoute"
              color="primary"
              variant="flat"
              size="large"
              :prepend-icon="mdiBookshelf"
            >
              Set up as a new vial
            </v-btn>
          </v-card-text>
        </v-card>

        <v-card v-if="calc.dose.value">
          <v-card-text>
            <MoreInfo label="Preview levels" lazy>
              <PkPanel
                flat
                :source="calc.peptide.value"
                :override="shelfVial?.pkOverride ?? null"
                :doses="pooled.doses"
                :preview="previewDose"
                :unit-label="unitLabel(state.doseUnit)"
                :now="now"
                :caption="pooledCaption"
              />
            </MoreInfo>
          </v-card-text>
        </v-card>
      </section>
    </div>

    <ShareDrawDialog
      v-if="calc.plan.value && calc.reading.value && calc.dose.value && calc.vial.value"
      v-model="sharing"
      :name="shareName"
      :vial="calc.vial.value"
      :diluent-ml="state.diluentMl ?? 0"
      :dose="calc.dose.value"
      :plan="calc.plan.value"
      :reading="calc.reading.value"
      :component-doses="calc.componentDoses.value"
      :solution-color="calc.solutionColor.value"
    />
  </div>
</template>

<style scoped>
.calc-layout {
  display: grid;
  gap: 16px;
}

.calc-inputs,
.calc-output {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

/* Tablets and up: inputs on the left, the answer beside them. */
@media (min-width: 840px) {
  .calc-layout {
    grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    align-items: start;
  }
}

.calc-vial-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.calc-shelf-bar,
.calc-action-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
</style>
