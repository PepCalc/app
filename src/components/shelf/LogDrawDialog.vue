<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from 'vue'
import type { DrawRow } from '@/db/database'
import { findPeptide, findSyringe, syringeCatalog } from '@/data'
import {
  DEFAULT_SPRAYER_ID,
  findSprayer,
  isSprayerId,
  NASAL_SPRAYERS,
  readNasalSpray,
  sprayLabel,
} from '@/domain/nasal'
import { concentrationOf, drawVolumeMl } from '@/domain/reconstitution'
import {
  isInjectableRoute,
  ROUTE_LABELS,
  routesForPeptide,
  type AdministrationRoute,
} from '@/domain/routes'
import { isValidSiteForRoute, SITE_LABELS, sitesForRoute, type InjectionSite } from '@/domain/sites'
import { readSyringe } from '@/domain/syringe'
import { doseUnitsFor, formatQuantity, roundTo, unitLabel, type AmountUnit } from '@/domain/units'
import { sameProductKey } from '@/domain/vials'
import {
  formatDateTime,
  fromLocalInputValue,
  nowIso,
  systemClock,
  toIso,
  toLocalInputValue,
} from '@/services/time'
import { useConfirmStore } from '@/stores/confirm'
import { useNotifyStore } from '@/stores/notify'
import { useProtocolsStore } from '@/stores/protocols'
import { useSettingsStore } from '@/stores/settings'
import { useShelfStore } from '@/stores/shelf'

/** Log a draw, or edit or delete an existing draw. */
const props = defineProps<{
  draw: DrawRow | null
  /** Vial to preselect when logging a new draw. */
  vialId?: string
  /** Epoch ms for a new entry's initial time; defaults to now. */
  startAt?: number
}>()
const open = defineModel<boolean>({ required: true })

const shelf = useShelfStore()
const protocols = useProtocolsStore()
const settings = useSettingsStore()
const notify = useNotifyStore()
const confirm = useConfirmStore()
const openedAt = ref(systemClock().getTime())
const titleId = useId()
const saving = ref(false)

const form = reactive({
  vialId: '',
  route: 'subq' as AdministrationRoute,
  dose: '',
  unit: 'mg' as AmountUnit,
  syringeId: '',
  sprayerId: DEFAULT_SPRAYER_ID,
  takenAt: '',
  site: null as InjectionSite | null,
  notes: '',
})

const vial = computed(() => shelf.vialById(form.vialId))
const availableRoutes = computed<readonly AdministrationRoute[]>(() => {
  const v = vial.value
  if (!v) return ['subq']
  const base = routesForPeptide(findPeptide(v.peptideId))
  return base.includes(form.route) ? base : [...base, form.route]
})
const routeSites = computed(() => sitesForRoute(form.route))
const showSites = computed(() => isInjectableRoute(form.route) && routeSites.value.length > 0)
const showVialSelect = computed(
  () => props.draw === null && !props.vialId && shelf.activeVials.length > 1,
)
const vialItems = computed(() =>
  shelf.activeVials.map((v) => ({ title: shelf.displayName(v), value: v.id })),
)

const lastDrawn = computed(() =>
  !props.draw && vial.value ? shelf.startingDoseHint(vial.value, openedAt.value) : null,
)

const siteSuggestion = computed(() =>
  vial.value
    ? protocols.nextSiteFor(sameProductKey(vial.value), form.route)
    : { prefill: null, nextInRotation: null },
)

function applyVialDefaults(targetVialId: string) {
  const chosen = shelf.vialById(targetVialId)
  if (!chosen) return
  const { dose, syringeId } = shelf.drawDefaultsFor(chosen)
  form.route = chosen.route
  form.dose = dose ? String(dose.value) : ''
  form.unit = dose?.unit ?? doseUnitsFor(chosen.unit)[0]!
  form.syringeId = syringeId && !isSprayerId(syringeId) ? syringeId : settings.defaultSyringeId
  form.sprayerId = isSprayerId(syringeId) ? syringeId! : DEFAULT_SPRAYER_ID
  form.site = isInjectableRoute(chosen.route)
    ? protocols.nextSiteFor(sameProductKey(chosen), chosen.route).prefill
    : null
}

// Reset from props each time the dialog opens, so an abandoned edit never leaks into the next.
watch(open, (isOpen) => {
  if (!isOpen) return
  openedAt.value = systemClock().getTime()
  const d = props.draw
  if (d) {
    form.vialId = d.vialId
    form.route = d.route
    form.dose = String(d.dose.value)
    form.unit = d.dose.unit
    form.syringeId = isSprayerId(d.syringeId) ? settings.defaultSyringeId : d.syringeId
    form.sprayerId = isSprayerId(d.syringeId) ? d.syringeId : DEFAULT_SPRAYER_ID
    form.takenAt = toLocalInputValue(d.takenAt)
    form.site = d.site ?? null
    form.notes = d.notes
    return
  }
  const initialVialId = props.vialId ?? shelf.activeVials[0]?.id ?? ''
  form.vialId = initialVialId
  form.route = 'subq'
  form.dose = ''
  form.unit = 'mg'
  form.syringeId = settings.defaultSyringeId
  form.sprayerId = DEFAULT_SPRAYER_ID
  form.site = null
  applyVialDefaults(initialVialId)
  form.takenAt = toLocalInputValue(props.startAt !== undefined ? toIso(props.startAt) : nowIso())
  form.notes = ''
})

watch(
  () => form.route,
  (next) => {
    if (!isValidSiteForRoute(form.site, next)) form.site = null
  },
)

watch(
  () => form.vialId,
  (next, prev) => {
    if (!open.value || props.draw !== null || !next || next === prev) return
    applyVialDefaults(next)
  },
)

const doseValue = computed(() => Number.parseFloat(form.dose))
const concentration = computed(() =>
  vial.value
    ? concentrationOf({ value: vial.value.amount, unit: vial.value.unit }, vial.value.diluentMl)
    : null,
)
const volumeMl = computed(() => {
  if (!concentration.value || !(doseValue.value > 0)) return null
  return drawVolumeMl({ value: doseValue.value, unit: form.unit }, concentration.value)
})
const reading = computed(() =>
  form.route !== 'nasal' && volumeMl.value !== null
    ? readSyringe(volumeMl.value, findSyringe(form.syringeId))
    : null,
)
const nasalReading = computed(() =>
  form.route === 'nasal' && volumeMl.value !== null && concentration.value && vial.value
    ? readNasalSpray(
        volumeMl.value,
        concentration.value,
        vial.value.diluentMl,
        form.unit,
        findSprayer(form.sprayerId),
      )
    : null,
)
const unitItems = computed(() =>
  vial.value ? doseUnitsFor(vial.value.unit).map((u) => ({ title: unitLabel(u), value: u })) : [],
)

async function save() {
  if (!vial.value || volumeMl.value === null || !form.takenAt) return
  saving.value = true
  const input = {
    vialId: vial.value.id,
    takenAt: fromLocalInputValue(form.takenAt),
    dose: { value: doseValue.value, unit: form.unit },
    volumeMl: volumeMl.value,
    syringeId: form.route === 'nasal' ? form.sprayerId : form.syringeId,
    route: form.route,
    site: showSites.value && isValidSiteForRoute(form.site, form.route) ? form.site : null,
    notes: form.notes.trim(),
  }
  try {
    if (props.draw) {
      await shelf.updateDraw(props.draw.id, input)
      notify.show('Draw updated', 'success')
    } else {
      await shelf.addDraw(input)
      notify.show(
        `Logged ${formatQuantity(input.dose)} of ${shelf.displayName(vial.value)}`,
        'success',
      )
    }
    open.value = false
  } catch {
    notify.show("Couldn't save. Try again.", 'error')
  } finally {
    saving.value = false
  }
}

async function remove() {
  const d = props.draw
  if (!d) return
  const ok = await confirm.ask({
    title: 'Delete this draw?',
    text: `${roundTo(d.dose.value, 4)} ${unitLabel(d.dose.unit)} on ${formatDateTime(d.takenAt)} will be added back to the vial.`,
    confirmText: 'Delete',
    destructive: true,
  })
  if (!ok) return
  await shelf.deleteDraw(d.id)
  notify.show('Draw deleted', 'success')
  open.value = false
}
</script>

<template>
  <v-dialog v-model="open" max-width="520" scrollable :aria-labelledby="titleId">
    <v-card>
      <v-card-item>
        <v-card-title :id="titleId">{{ draw ? 'Edit draw' : 'Log a draw' }}</v-card-title>
        <v-card-subtitle v-if="vial && !showVialSelect">{{
          shelf.displayName(vial)
        }}</v-card-subtitle>
      </v-card-item>
      <v-card-text>
        <v-form class="pc-stack" @submit.prevent="save">
          <v-select v-if="showVialSelect" v-model="form.vialId" :items="vialItems" label="Vial" />
          <div v-if="availableRoutes.length > 1">
            <p class="pc-label">Administration</p>
            <v-btn-toggle
              v-model="form.route"
              role="group"
              mandatory
              density="comfortable"
              aria-label="Administration route"
            >
              <v-btn v-for="r in availableRoutes" :key="r" :value="r">
                {{ ROUTE_LABELS[r] }}
              </v-btn>
            </v-btn-toggle>
          </div>
          <div class="d-flex ga-3 align-start">
            <v-text-field
              v-model="form.dose"
              label="Dose"
              type="number"
              inputmode="decimal"
              :hint="lastDrawn ?? undefined"
              persistent-hint
              autofocus
            />
            <v-select v-model="form.unit" :items="unitItems" label="Unit" class="log-draw__unit" />
          </div>
          <v-select
            v-if="form.route === 'nasal'"
            v-model="form.sprayerId"
            :items="NASAL_SPRAYERS.map((s) => ({ title: s.label, value: s.id }))"
            label="Spray pump"
          />
          <v-select
            v-else
            v-model="form.syringeId"
            :items="syringeCatalog.syringes.map((s) => ({ title: s.label, value: s.id }))"
            label="Syringe"
          />
          <v-text-field v-model="form.takenAt" label="Taken at" type="datetime-local" />
          <fieldset v-if="showSites" class="log-draw__sites">
            <legend class="pc-label">Where (optional)</legend>
            <v-chip-group
              :model-value="form.site ?? undefined"
              column
              color="primary"
              @update:model-value="form.site = ($event as InjectionSite | undefined) ?? null"
            >
              <v-chip
                v-for="site in routeSites"
                :key="site"
                :value="site"
                :aria-pressed="form.site === site"
                tag="button"
                type="button"
                filter
              >
                {{ SITE_LABELS[site] }}
              </v-chip>
            </v-chip-group>
            <p v-if="siteSuggestion.nextInRotation && !draw" class="text-body-small pc-faint">
              Next in rotation: {{ SITE_LABELS[siteSuggestion.nextInRotation] }}
            </p>
          </fieldset>
          <v-textarea v-model="form.notes" label="Notes (optional)" />
          <div v-if="nasalReading" class="pc-inset pa-3 pc-num" data-testid="log-draw-reading">
            Spray <strong>{{ sprayLabel(nasalReading.sprays) }}</strong> ({{
              roundTo(nasalReading.volumeMl, 3)
            }}
            mL · {{ formatQuantity(nasalReading.dosePerSpray) }}/spray)
          </div>
          <div v-else-if="reading" class="pc-inset pa-3 pc-num" data-testid="log-draw-reading">
            Draw <strong>{{ roundTo(reading.scaleValue, 2) }} {{ reading.scaleUnit }}</strong> ({{
              roundTo(reading.volumeMl, 3)
            }}
            mL)
          </div>
          <template v-if="draw">
            <v-divider />
            <div>
              <v-btn variant="text" color="error" @click="remove">Delete draw</v-btn>
            </div>
          </template>
        </v-form>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">Cancel</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :disabled="volumeMl === null || !form.takenAt"
          :loading="saving"
          @click="save"
        >
          {{ draw ? 'Save' : 'Log draw' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.log-draw__unit {
  max-width: 120px;
}

.log-draw__sites {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
</style>
