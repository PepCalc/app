<script setup lang="ts">
import { computed, ref } from 'vue'
import { popularPeptides } from '@/data'
import { CUSTOM_PEPTIDE, type useCalculator } from '@/composables/useCalculator'
import type { MixContext } from '@/composables/useDiluentAdvisor'
import { ROUTE_LABELS, type AdministrationRoute } from '@/domain/routes'
import { unitLabel, type AmountUnit } from '@/domain/units'
import PresetPicker from '@/components/common/PresetPicker.vue'
import DiluentAdvisor from '@/components/calculator/DiluentAdvisor.vue'
import PeptidePickerDialog, {
  type PickerMode,
} from '@/components/calculator/PeptidePickerDialog.vue'
import {
  mdiLockOutline,
  mdiPencilOutline,
  mdiViewGridOutline,
  mdiWaterPlusOutline,
} from '@/plugins/icons'

const props = withDefaults(
  defineProps<{
    calc: ReturnType<typeof useCalculator>
    /** When true, displays the vial's contents and water as locked read-only fields. */
    locked?: boolean
  }>(),
  { locked: false },
)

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
const advising = ref(false)

function openPicker(mode: PickerMode = 'all') {
  pickerMode.value = mode
  pickingPeptide.value = true
}

function onSelectPeptide(value: string) {
  if (value === MORE_CUSTOM) {
    openPicker('all')
    return
  }
  props.calc.actions.selectPeptide(value)
}

function onComponentAmountInput(index: number, raw: string) {
  const parsed = Number.parseFloat(raw)
  props.calc.actions.setComponentAmount(index, Number.isFinite(parsed) ? parsed : 0)
}

const selectedPeptideLabel = computed(() => {
  if (props.calc.peptide.value) return props.calc.peptide.value.name
  const custom = props.calc.state.customName.trim()
  if (custom) return custom
  return props.calc.isBlend.value ? 'Custom blend' : 'Custom peptide'
})

const mixContext = computed<MixContext>(() => ({
  peptide: props.calc.peptide.value,
  components: props.calc.state.components,
  vial: props.calc.vial.value,
  syringe: props.calc.syringe.value,
  route: props.calc.state.route,
  sprayer: props.calc.sprayer.value,
}))

const lockedVialAmountText = computed(() =>
  props.calc.state.vialAmount !== null
    ? `${props.calc.state.vialAmount} ${unitLabel(props.calc.state.vialUnit)}`
    : '',
)

const lockedDiluentText = computed(() =>
  props.calc.state.diluentMl !== null ? `${props.calc.state.diluentMl} mL` : '',
)

const showLockedRoute = computed(
  () => props.calc.availableRoutes.value.length > 1 || props.calc.state.route !== 'subq',
)
</script>

<template>
  <template v-if="locked">
    <v-card data-testid="locked-vial-fields">
      <v-card-item>
        <p class="pc-eyebrow">Vial contents · Locked</p>
      </v-card-item>
      <v-card-text class="pc-stack">
        <template v-if="calc.isBlend.value">
          <div class="pc-stack pc-stack--tight">
            <p class="pc-label">Composition per vial</p>
            <v-text-field
              v-for="(c, i) in calc.state.components"
              :key="`${i}-${c.name}`"
              :model-value="String(c.amountMg)"
              :label="`${c.name} amount`"
              suffix="mg"
              :prepend-inner-icon="mdiLockOutline"
              readonly
              class="vial-mix__component-amount"
            />
            <p class="text-body-small pc-faint">
              Total: <strong class="pc-num">{{ calc.state.vialAmount }} mg</strong>
            </p>
          </div>
        </template>
        <v-text-field
          v-else
          :model-value="lockedVialAmountText"
          label="Peptide in vial"
          :prepend-inner-icon="mdiLockOutline"
          readonly
        />

        <v-text-field
          :model-value="lockedDiluentText"
          :label="calc.state.route === 'nasal' ? 'Liquid added' : 'Bacteriostatic water added'"
          :prepend-inner-icon="mdiLockOutline"
          readonly
        />

        <v-text-field
          v-if="showLockedRoute"
          :model-value="ROUTE_LABELS[calc.state.route]"
          label="Administration"
          :prepend-inner-icon="mdiLockOutline"
          readonly
        />

        <p class="text-body-small pc-faint">
          Locked to this shelf vial. Edit contents or water on the vial page.
        </p>
      </v-card-text>
    </v-card>
  </template>

  <template v-else>
    <v-card>
      <v-card-item>
        <p class="pc-eyebrow">1 · Peptide</p>
      </v-card-item>
      <v-card-text class="pc-stack">
        <v-select
          :model-value="calc.state.peptideId"
          :items="peptideItems"
          item-title="title"
          item-value="value"
          label="Peptide"
          :menu-props="{ maxHeight: 400 }"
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
          v-if="calc.state.peptideId === CUSTOM_PEPTIDE"
          :model-value="calc.state.customName"
          label="Name"
          :placeholder="calc.isBlend.value ? 'e.g. CJC-1295 + Ipamorelin' : 'e.g. Epitalon'"
          @update:model-value="calc.actions.setCustomName($event)"
        />
        <p v-if="calc.peptide.value" class="text-body-medium pc-muted">
          {{ calc.peptide.value.summary }}
        </p>
        <div v-if="calc.availableRoutes.value.length > 1">
          <p class="pc-label">Administration</p>
          <v-btn-toggle
            :model-value="calc.state.route"
            role="group"
            mandatory
            density="comfortable"
            aria-label="Administration route"
            @update:model-value="calc.actions.setRoute($event as AdministrationRoute)"
          >
            <v-btn v-for="r in calc.availableRoutes.value" :key="r" :value="r">
              {{ ROUTE_LABELS[r] }}
            </v-btn>
          </v-btn-toggle>
        </div>
      </v-card-text>
    </v-card>

    <v-card>
      <v-card-item>
        <p class="pc-eyebrow">2 · Vial</p>
      </v-card-item>
      <v-card-text class="pc-stack">
        <template v-if="calc.isBlend.value">
          <div class="pc-stack pc-stack--tight">
            <p class="pc-label">Composition per vial</p>
            <v-text-field
              v-for="(c, i) in calc.state.components"
              :key="`${i}-${c.name}`"
              :model-value="String(c.amountMg)"
              :label="`${c.name} amount`"
              suffix="mg"
              type="number"
              inputmode="decimal"
              class="vial-mix__component-amount"
              @update:model-value="onComponentAmountInput(i, $event)"
            />
            <p class="text-body-small pc-faint">
              Vendor compositions differ. Match these to your vial's label. Total:
              <strong class="pc-num">{{ calc.state.vialAmount }} mg</strong>
            </p>
            <div v-if="calc.state.peptideId === CUSTOM_PEPTIDE">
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
            :model-value="calc.state.vialAmount"
            input-id="vial-amount"
            label="Peptide in vial"
            :presets="calc.peptide.value?.vialSizes.values ?? []"
            :unit-label="unitLabel(calc.state.vialUnit)"
            :hint="calc.peptide.value ? 'Use the amount printed on your vial.' : undefined"
            @update:model-value="calc.actions.setVialAmount($event)"
          />
          <v-btn-toggle
            v-if="calc.state.peptideId === CUSTOM_PEPTIDE"
            :model-value="calc.state.vialUnit"
            mandatory
            density="comfortable"
            aria-label="Vial unit"
            @update:model-value="calc.actions.setVialUnit($event as AmountUnit)"
          >
            <v-btn value="mg">mg</v-btn>
            <v-btn value="iu">IU</v-btn>
          </v-btn-toggle>
        </template>

        <PresetPicker
          :model-value="calc.state.diluentMl"
          input-id="diluent"
          :label="calc.state.route === 'nasal' ? 'Liquid added' : 'Bacteriostatic water added'"
          :presets="calc.diluentPresets.value"
          unit-label="mL"
          :hint="
            calc.state.route === 'nasal'
              ? 'Sterile saline or sterile water is gentler on nasal mucosa; bacteriostatic water adds a preservative that can sting.'
              : 'More water makes small doses easier to measure but increases each dose\'s volume.'
          "
          @update:model-value="calc.actions.setDiluentMl($event)"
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
        <slot name="vial-extra" />
      </v-card-text>
    </v-card>

    <DiluentAdvisor
      v-model="advising"
      :context="mixContext"
      :dose="calc.dose.value"
      @choose="calc.actions.setDiluentMl($event)"
    />

    <PeptidePickerDialog
      v-model="pickingPeptide"
      :current-peptide-id="calc.state.peptideId"
      :initial-mode="pickerMode"
      :current-custom-name="calc.state.customName"
      :current-vial-unit="calc.state.vialUnit"
      :current-vial-amount="calc.state.vialAmount"
      :current-components="calc.state.peptideId === CUSTOM_PEPTIDE ? calc.state.components : []"
      @select="calc.actions.selectPeptide($event)"
      @select-custom="calc.actions.selectCustom($event)"
      @select-custom-blend="calc.actions.selectCustomBlend($event)"
    />
  </template>
</template>

<style scoped>
.vial-mix__component-amount {
  max-width: 180px;
}
</style>
