<script setup lang="ts">
import { computed } from 'vue'
import type { useCalculator } from '@/composables/useCalculator'
import { formatQuantity, unitLabel, type AmountUnit } from '@/domain/units'
import PresetPicker from '@/components/common/PresetPicker.vue'
import SourceBadge from '@/components/common/SourceBadge.vue'

const props = withDefaults(
  defineProps<{
    calc: ReturnType<typeof useCalculator>
    eyebrow: string
    caption?: string
    hintOverride?: string | null
    clearable?: boolean
    /** Omit the outer v-card wrapper when embedded inside an expandable parent card. */
    flat?: boolean
  }>(),
  { caption: undefined, hintOverride: null, clearable: false, flat: false },
)

const doseLabel = computed(() => {
  if (props.calc.doseComponent.value) {
    const name = props.calc.doseComponent.value.name.trim()
    return name ? `${name} dose` : 'Component dose'
  }
  return props.calc.isBlend.value ? 'Total blend dose' : 'Dose'
})

const activeDosePresets = computed(() => {
  const source = props.calc.dosePresetSource.value
  return source && source.unit === props.calc.state.doseUnit ? source : null
})

const doseHint = computed(() => {
  if (props.hintOverride) return props.hintOverride
  if (props.calc.doseComponent.value && props.calc.dose.value) {
    return `Total blend draw: ${formatQuantity(props.calc.dose.value)}.`
  }
  if (!props.calc.dosePresetSource.value) return 'No established dose. Enter your own.'
  return undefined
})
</script>

<template>
  <div v-if="flat" class="pc-stack">
    <div class="d-flex align-center justify-space-between ga-2">
      <p class="pc-eyebrow">{{ eyebrow }}</p>
      <v-btn
        v-if="clearable && calc.state.doseValue !== null"
        variant="text"
        size="small"
        @click="calc.actions.clearDose()"
      >
        Clear
      </v-btn>
    </div>

    <p v-if="caption" class="text-body-small pc-muted">{{ caption }}</p>

    <div v-if="calc.isBlend.value && calc.state.components.length > 1">
      <p class="pc-label">Dose by</p>
      <v-btn-toggle
        :model-value="calc.state.doseBy === null ? 'total' : calc.state.doseBy"
        role="group"
        mandatory
        density="comfortable"
        class="pc-toggle-wrap"
        aria-label="Dose by"
        @update:model-value="calc.actions.setDoseBy($event === 'total' ? null : ($event as number))"
      >
        <v-btn value="total">Total blend</v-btn>
        <v-btn v-for="(c, i) in calc.state.components" :key="`${i}-${c.name}`" :value="i">
          {{ c.name || `Component ${i + 1}` }}
        </v-btn>
      </v-btn-toggle>
    </div>

    <v-btn-toggle
      v-if="calc.doseUnits.value.length > 1"
      :model-value="calc.state.doseUnit"
      mandatory
      density="comfortable"
      aria-label="Dose unit"
      @update:model-value="calc.actions.setDoseUnit($event as AmountUnit)"
    >
      <v-btn v-for="u in calc.doseUnits.value" :key="u" :value="u">{{ unitLabel(u) }}</v-btn>
    </v-btn-toggle>

    <PresetPicker
      :model-value="calc.state.doseValue"
      input-id="dose"
      :label="doseLabel"
      :presets="activeDosePresets?.values ?? []"
      :unit-label="unitLabel(calc.state.doseUnit)"
      :hint="doseHint"
      @update:model-value="calc.actions.setDoseValue($event)"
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
      <span v-else class="text-body-small pc-muted">{{ activeDosePresets.source.citation }}</span>
    </div>
  </div>

  <v-card v-else>
    <v-card-item>
      <p class="pc-eyebrow">{{ eyebrow }}</p>
      <template v-if="clearable && calc.state.doseValue !== null" #append>
        <v-btn variant="text" size="small" @click="calc.actions.clearDose()">Clear</v-btn>
      </template>
    </v-card-item>
    <v-card-text class="pc-stack">
      <p v-if="caption" class="text-body-small pc-muted">{{ caption }}</p>

      <div v-if="calc.isBlend.value && calc.state.components.length > 1">
        <p class="pc-label">Dose by</p>
        <v-btn-toggle
          :model-value="calc.state.doseBy === null ? 'total' : calc.state.doseBy"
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
          <v-btn v-for="(c, i) in calc.state.components" :key="`${i}-${c.name}`" :value="i">
            {{ c.name || `Component ${i + 1}` }}
          </v-btn>
        </v-btn-toggle>
      </div>

      <v-btn-toggle
        v-if="calc.doseUnits.value.length > 1"
        :model-value="calc.state.doseUnit"
        mandatory
        density="comfortable"
        aria-label="Dose unit"
        @update:model-value="calc.actions.setDoseUnit($event as AmountUnit)"
      >
        <v-btn v-for="u in calc.doseUnits.value" :key="u" :value="u">{{ unitLabel(u) }}</v-btn>
      </v-btn-toggle>

      <PresetPicker
        :model-value="calc.state.doseValue"
        input-id="dose"
        :label="doseLabel"
        :presets="activeDosePresets?.values ?? []"
        :unit-label="unitLabel(calc.state.doseUnit)"
        :hint="doseHint"
        @update:model-value="calc.actions.setDoseValue($event)"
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
        <span v-else class="text-body-small pc-muted">{{ activeDosePresets.source.citation }}</span>
      </div>
    </v-card-text>
  </v-card>
</template>
