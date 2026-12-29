<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { findPeptide, popularPeptides } from '@/data'
import { CUSTOM_PEPTIDE, useCalculator } from '@/composables/useCalculator'
import { useNow } from '@/composables/useNow'
import { useSettingsStore } from '@/stores/settings'
import { useShelfStore } from '@/stores/shelf'
import { useNotifyStore } from '@/stores/notify'
import { useProtocolsStore } from '@/stores/protocols'
import { sameProductKey } from '@/domain/vials'
import { isSprayerId } from '@/domain/nasal'
import { isInjectableRoute, isValidRoute, ROUTE_LABELS } from '@/domain/routes'
import { formatQuantity, unitLabel } from '@/domain/units'
import type { DoseEvent } from '@/domain/pk'
import { nowIso } from '@/services/time'
import MoreInfo from '@/components/common/MoreInfo.vue'
import PresetPicker from '@/components/common/PresetPicker.vue'
import SourceBadge from '@/components/common/SourceBadge.vue'
import DrawResult from '@/components/calculator/DrawResult.vue'
import NasalResult from '@/components/calculator/NasalResult.vue'
import DiluentAdvisor from '@/components/calculator/DiluentAdvisor.vue'
import PeptidePickerDialog, {
  type PickerMode,
} from '@/components/calculator/PeptidePickerDialog.vue'
import type { MixContext } from '@/composables/useDiluentAdvisor'
import PkPanel from '@/components/charts/PkPanel.vue'
import ShareDrawDialog from '@/components/share/ShareDrawDialog.vue'
import {
  mdiBookshelf,
  mdiNeedle,
  mdiPencilOutline,
  mdiViewGridOutline,
  mdiWaterPlusOutline,
} from '@/plugins/icons'

const route = useRoute()
const router = useRouter()
const settings = useSettingsStore()
const shelf = useShelfStore()
const protocols = useProtocolsStore()
const notify = useNotifyStore()
const now = useNow()

const calc = useCalculator({ syringeId: settings.defaultSyringeId })
const { state } = calc

const MORE_CUSTOM = '__more__'

const peptideItems = [
  ...popularPeptides.map((p) => ({
    title: p.name,
    value: p.id,
    subtitle: p.kind === 'blend' ? 'Blend' : p.aliases.slice(0, 2).join(', '),
  })),
  {
    title: 'More / Custom',
    value: MORE_CUSTOM,
    subtitle: 'All peptides, custom peptide or blend',
  },
]

const pickingPeptide = ref(false)
const pickerMode = ref<PickerMode>('all')

function openPicker(mode: PickerMode = 'all') {
  pickerMode.value = mode
  pickingPeptide.value = true
}

function onSelectPeptide(value: string) {
  if (value === MORE_CUSTOM) {
    openPicker('all')
    return
  }
  calc.actions.selectPeptide(value)
}

const selectedPeptideLabel = computed(() => {
  if (calc.peptide.value) return calc.peptide.value.name
  const custom = state.customName.trim()
  if (custom) return custom
  return calc.isBlend.value ? 'Custom blend' : 'Custom peptide'
})

/** A shelf vial selected with ?vial=<id>; its amount and water are fixed. */
const shelfVial = computed(() => {
  const id = route.query.vial
  return typeof id === 'string' ? shelf.vialById(id) : undefined
})

/*
 * Load the vial's values once per vial id. Logging a draw reloads the shelf and replaces the
 * vial object; reacting to that would reset the dose the user is entering. The dose and syringe
 * start from the last draw (see startingDose).
 */
watch(
  () => shelfVial.value?.id,
  () => {
    const vial = shelfVial.value
    if (!vial) return
    const { dose, syringeId } = shelf.drawDefaultsFor(vial)
    calc.actions.selectPeptide(vial.peptideId ?? CUSTOM_PEPTIDE)
    Object.assign(state, {
      customName: vial.peptideId ? '' : vial.name,
      route: vial.route,
      vialAmount: vial.amount,
      vialUnit: vial.unit,
      diluentMl: vial.diluentMl,
      components: vial.components?.map((c) => ({ ...c })) ?? [],
      ...(dose ? { doseBy: null, doseValue: dose.value, doseUnit: dose.unit } : {}),
      ...(vial.route === 'nasal'
        ? { sprayerId: isSprayerId(syringeId) ? syringeId! : state.sprayerId }
        : { syringeId: syringeId ?? state.syringeId }),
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
    state.syringeId = id
  },
)

const advising = ref(false)
const sharing = ref(false)

const shareName = computed(() =>
  shelfVial.value ? shelf.displayName(shelfVial.value) : selectedPeptideLabel.value,
)
const mixContext = computed<MixContext>(() => ({
  peptide: calc.peptide.value,
  components: state.components,
  vial: calc.vial.value,
  syringe: calc.syringe.value,
  route: state.route,
  sprayer: calc.sprayer.value,
}))

const doseLabel = computed(() => {
  if (calc.doseComponent.value) {
    const name = calc.doseComponent.value.name.trim()
    return name ? `${name} dose` : 'Component dose'
  }
  return calc.isBlend.value ? 'Total blend dose' : 'Dose'
})

const activeDosePresets = computed(() => {
  const source = calc.dosePresetSource.value
  return source && source.unit === state.doseUnit ? source : null
})

const doseHint = computed(() => {
  const lastDrawn = shelfVial.value ? shelf.startingDoseHint(shelfVial.value, now.value) : null
  if (lastDrawn) return lastDrawn
  if (calc.doseComponent.value && calc.dose.value) {
    return `Total blend draw: ${formatQuantity(calc.dose.value)}.`
  }
  if (!calc.dosePresetSource.value) return 'No established dose. Enter your own.'
  return undefined
})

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

const balance = computed(() => (shelfVial.value ? shelf.balanceOf(shelfVial.value) : null))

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

async function saveToShelf() {
  if (!calc.vial.value || !state.diluentMl) return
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
    reconstitutedAt: nowIso(),
    status: 'active',
    notes: '',
  })
  notify.show(`${shelf.displayName(vial)} added to your shelf`, 'success')
  await router.replace({ name: 'calculator', query: { vial: vial.id } })
}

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
        <v-card v-if="shelfVial" class="pc-card-soft">
          <v-card-item>
            <p class="pc-eyebrow">From your shelf</p>
            <v-card-title>{{ shelf.displayName(shelfVial) }}</v-card-title>
            <v-card-subtitle class="pc-num">
              {{ formatQuantity({ value: shelfVial.amount, unit: shelfVial.unit }) }} in
              {{ shelfVial.diluentMl }} mL
              <template v-if="shelfVial.route !== 'subq'">
                · {{ ROUTE_LABELS[shelfVial.route] }}
              </template>
              <template v-if="balance">
                ·
                {{ formatQuantity({ value: balance.remainingAmount, unit: shelfVial.unit }) }} left
              </template>
            </v-card-subtitle>
          </v-card-item>
          <v-card-actions class="flex-wrap">
            <v-btn :to="{ name: 'vial', params: { id: shelfVial.id } }" variant="text"
              >Open vial</v-btn
            >
            <v-menu v-if="otherVials.length">
              <template #activator="{ props: menuProps }">
                <v-btn v-bind="menuProps" variant="text">Use a different vial</v-btn>
              </template>
              <v-list>
                <v-list-item
                  v-for="v in otherVials"
                  :key="v.id"
                  :title="shelf.displayName(v)"
                  :subtitle="`${formatQuantity({ value: v.amount, unit: v.unit })} in ${v.diluentMl} mL`"
                  @click="useVial(v.id)"
                />
              </v-list>
            </v-menu>
            <v-btn variant="text" @click="clearShelfVial">Use a different peptide</v-btn>
          </v-card-actions>
        </v-card>

        <v-card v-else>
          <v-card-item>
            <p class="pc-eyebrow">1 · Peptide</p>
          </v-card-item>
          <v-card-text class="pc-stack">
            <v-select
              :model-value="state.peptideId"
              :items="peptideItems"
              item-title="title"
              item-value="value"
              label="Peptide"
              :menu-props="{ maxHeight: 540 }"
              @update:model-value="onSelectPeptide($event as string)"
            >
              <template #selection>
                <span class="v-select__selection-text">{{ selectedPeptideLabel }}</span>
              </template>
              <template #item="{ props: itemProps, item }">
                <v-divider v-if="item.value === MORE_CUSTOM" class="my-1" />
                <v-list-item
                  v-bind="itemProps"
                  :subtitle="item.subtitle"
                  :prepend-icon="item.value === MORE_CUSTOM ? mdiViewGridOutline : undefined"
                />
              </template>
            </v-select>
            <v-text-field
              v-if="state.peptideId === CUSTOM_PEPTIDE"
              v-model="state.customName"
              label="Name"
              :placeholder="calc.isBlend.value ? 'e.g. CJC-1295 + Ipamorelin' : 'e.g. Epitalon'"
            />
            <p v-if="calc.peptide.value" class="text-body-medium pc-muted">
              {{ calc.peptide.value.summary }}
            </p>
            <div v-if="calc.availableRoutes.value.length > 1">
              <p class="pc-label">Administration</p>
              <v-btn-toggle
                :model-value="state.route"
                role="group"
                mandatory
                density="comfortable"
                aria-label="Administration route"
                @update:model-value="calc.actions.setRoute($event)"
              >
                <v-btn v-for="r in calc.availableRoutes.value" :key="r" :value="r">
                  {{ ROUTE_LABELS[r] }}
                </v-btn>
              </v-btn-toggle>
            </div>
          </v-card-text>
        </v-card>

        <v-card v-if="!shelfVial">
          <v-card-item>
            <p class="pc-eyebrow">2 · Vial</p>
          </v-card-item>
          <v-card-text class="pc-stack">
            <template v-if="calc.isBlend.value">
              <div class="pc-stack pc-stack--tight">
                <p class="pc-label">Composition per vial</p>
                <v-text-field
                  v-for="(c, i) in state.components"
                  :key="c.name"
                  v-model.number="state.components[i]!.amountMg"
                  :label="`${c.name} amount`"
                  suffix="mg"
                  type="number"
                  inputmode="decimal"
                  class="calc-component-amount"
                />
                <p class="text-body-small pc-faint">
                  Vendor compositions differ. Match these to your vial's label. Total:
                  <strong class="pc-num">{{ state.vialAmount }} mg</strong>
                </p>
                <div v-if="state.peptideId === CUSTOM_PEPTIDE">
                  <v-btn
                    variant="tonal"
                    size="small"
                    :prepend-icon="mdiPencilOutline"
                    @click="openPicker('blend')"
                  >
                    Edit components
                  </v-btn>
                </div>
              </div>
            </template>
            <template v-else>
              <PresetPicker
                v-model="state.vialAmount"
                input-id="vial-amount"
                label="Peptide in vial"
                :presets="calc.peptide.value?.vialSizes.values ?? []"
                :unit-label="unitLabel(state.vialUnit)"
                :hint="calc.peptide.value ? 'Use the amount printed on your vial.' : undefined"
              />
              <v-btn-toggle
                v-if="state.peptideId === CUSTOM_PEPTIDE"
                v-model="state.vialUnit"
                mandatory
                density="comfortable"
                aria-label="Vial unit"
              >
                <v-btn value="mg">mg</v-btn>
                <v-btn value="iu">IU</v-btn>
              </v-btn-toggle>
            </template>

            <PresetPicker
              v-model="state.diluentMl"
              input-id="diluent"
              :label="state.route === 'nasal' ? 'Liquid added' : 'Bacteriostatic water added'"
              :presets="calc.diluentPresets.value"
              unit-label="mL"
              :hint="
                state.route === 'nasal'
                  ? 'Sterile saline or sterile water is gentler on nasal mucosa; bacteriostatic water adds a preservative that can sting.'
                  : 'More water makes small doses easier to measure but increases each dose\'s volume.'
              "
            >
              <template #action>
                <v-btn
                  variant="tonal"
                  size="small"
                  :prepend-icon="mdiWaterPlusOutline"
                  :disabled="!calc.vial.value"
                  @click="advising = true"
                >
                  Help me choose
                </v-btn>
              </template>
            </PresetPicker>
          </v-card-text>
          <v-card-actions>
            <v-btn
              color="primary"
              variant="tonal"
              size="large"
              :prepend-icon="mdiBookshelf"
              :disabled="!calc.vial.value || !state.diluentMl"
              @click="saveToShelf"
            >
              Save vial to shelf
            </v-btn>
            <span class="text-body-small pc-faint">Track this vial and log draws.</span>
          </v-card-actions>
        </v-card>

        <v-card>
          <v-card-item>
            <p class="pc-eyebrow">{{ shelfVial ? 'Dose' : '3 · Dose' }}</p>
          </v-card-item>
          <v-card-text class="pc-stack">
            <div v-if="calc.isBlend.value && state.components.length > 1">
              <p class="pc-label">Dose by</p>
              <v-btn-toggle
                :model-value="state.doseBy === null ? 'total' : state.doseBy"
                role="group"
                mandatory
                density="comfortable"
                class="pc-toggle-wrap"
                aria-label="Dose by"
                @update:model-value="
                  calc.actions.setDoseBy($event === 'total' ? null : ($event as number))
                "
              >
                <v-btn value="total">Total blend</v-btn>
                <v-btn v-for="(c, i) in state.components" :key="`${i}-${c.name}`" :value="i">
                  {{ c.name || `Component ${i + 1}` }}
                </v-btn>
              </v-btn-toggle>
            </div>
            <v-btn-toggle
              v-if="calc.doseUnits.value.length > 1"
              :model-value="state.doseUnit"
              mandatory
              density="comfortable"
              aria-label="Dose unit"
              @update:model-value="calc.actions.setDoseUnit($event)"
            >
              <v-btn v-for="u in calc.doseUnits.value" :key="u" :value="u">{{
                unitLabel(u)
              }}</v-btn>
            </v-btn-toggle>
            <PresetPicker
              v-model="state.doseValue"
              input-id="dose"
              :label="doseLabel"
              :presets="activeDosePresets?.values ?? []"
              :unit-label="unitLabel(state.doseUnit)"
              :hint="doseHint"
            />
            <div v-if="activeDosePresets" class="d-flex flex-wrap ga-2 align-center">
              <SourceBadge :kind="activeDosePresets.source.kind" />
              <a
                v-if="activeDosePresets.source.url"
                :href="activeDosePresets.source.url"
                target="_blank"
                rel="noopener noreferrer"
                class="text-body-small"
                >{{ activeDosePresets.source.citation }}</a
              >
              <span v-else class="text-body-small pc-muted">{{
                activeDosePresets.source.citation
              }}</span>
            </div>
          </v-card-text>
        </v-card>
      </section>

      <section class="calc-output" aria-label="Result">
        <NasalResult
          v-if="
            state.route === 'nasal' && calc.plan.value && calc.nasalReading.value && calc.dose.value
          "
          v-model:sprayer-id="state.sprayerId"
          :plan="calc.plan.value"
          :reading="calc.nasalReading.value"
          :all-readings="calc.allNasalReadings.value"
          :warnings="calc.warnings.value"
          :component-doses="calc.componentDoses.value"
          :dose="calc.dose.value"
          @draw="calc.actions.setDrawMl"
        />
        <DrawResult
          v-else-if="
            state.route !== 'nasal' && calc.plan.value && calc.reading.value && calc.dose.value
          "
          v-model:syringe-id="state.syringeId"
          :plan="calc.plan.value"
          :reading="calc.reading.value"
          :all-readings="calc.allReadings.value"
          :warnings="calc.warnings.value"
          :component-doses="calc.componentDoses.value"
          :better-syringe="calc.betterSyringe.value"
          :dose="calc.dose.value"
          :route="state.route"
          :solution-color="calc.solutionColor.value"
          @share="sharing = true"
          @draw="calc.actions.setDrawMl"
        />
        <v-card v-else variant="tonal">
          <v-card-text class="pc-muted">
            <template v-if="calc.error.value">{{ calc.error.value }}</template>
            <template v-else>{{ missingInputText }}</template>
          </v-card-text>
        </v-card>

        <div v-if="calc.plan.value && shelfVial" class="d-flex flex-wrap ga-2">
          <v-btn
            color="primary"
            variant="flat"
            size="large"
            :prepend-icon="mdiNeedle"
            @click="logDraw"
          >
            Log this draw now
          </v-btn>
        </div>

        <MoreInfo v-if="calc.dose.value" label="Preview levels" lazy>
          <PkPanel
            :source="calc.peptide.value"
            :override="shelfVial?.pkOverride ?? null"
            :doses="pooled.doses"
            :preview="previewDose"
            :unit-label="unitLabel(state.doseUnit)"
            :now="now"
            :caption="pooledCaption"
          />
        </MoreInfo>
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

    <DiluentAdvisor
      v-model="advising"
      :context="mixContext"
      :dose="calc.dose.value"
      @choose="state.diluentMl = $event"
    />

    <PeptidePickerDialog
      v-model="pickingPeptide"
      :current-peptide-id="state.peptideId"
      :initial-mode="pickerMode"
      :current-custom-name="state.customName"
      :current-vial-unit="state.vialUnit"
      :current-vial-amount="state.vialAmount"
      :current-components="state.peptideId === CUSTOM_PEPTIDE ? state.components : []"
      @select="calc.actions.selectPeptide($event)"
      @select-custom="calc.actions.selectCustom($event)"
      @select-custom-blend="calc.actions.selectCustomBlend($event)"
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

.calc-component-amount {
  max-width: 180px;
}
</style>
