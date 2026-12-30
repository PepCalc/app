<script setup lang="ts">
import { computed, ref } from 'vue'
import { findPeptide } from '@/data'
import type { ProtocolRow } from '@/db/database'
import type { NewProtocol } from '@/db/repository'
import { describeInterval, type CalendarSpec } from '@/domain/calendar'
import { levelKey, levelsCaption } from '@/domain/levels'
import { reminderPlanFor } from '@/domain/reminderDays'
import { MAX_PENDING, planAtTimes, planReminders } from '@/domain/reminders'
import {
  courseText,
  dueState,
  dueText,
  lastDrawFor,
  remainingFraction,
  scheduleText,
  slots,
} from '@/domain/schedule'
import { ROUTE_LABELS } from '@/domain/routes'
import { SITE_LABELS } from '@/domain/sites'
import { formatQuantity, roundTo, unitLabel } from '@/domain/units'
import { useEntries } from '@/composables/useEntries'
import { useNow } from '@/composables/useNow'
import {
  buildProtocolReminderPlan,
  REMINDER_HORIZON_DAYS,
  remindersSupported,
} from '@/composables/useReminderSync'
import {
  atLocalTime,
  fileDate,
  formatDateTime,
  formatTimeOfDay,
  localCalendar,
  localParts,
  toEpochMs,
  weekdayName,
} from '@/services/time'
import { useConfirmStore } from '@/stores/confirm'
import { useLogStore } from '@/stores/log'
import { useNotifyStore } from '@/stores/notify'
import { useProtocolsStore } from '@/stores/protocols'
import { useSettingsStore } from '@/stores/settings'
import { useShelfStore } from '@/stores/shelf'
import PkPanel from '@/components/charts/PkPanel.vue'
import EntriesTimeline from '@/components/journal/EntriesTimeline.vue'
import DoseCountdown from '@/components/protocols/DoseCountdown.vue'
import ProtocolDialog from '@/components/protocols/ProtocolDialog.vue'
import AddReminderDialog from '@/components/reminders/AddReminderDialog.vue'
import ReminderControls from '@/components/reminders/ReminderControls.vue'
import VialCard from '@/components/shelf/VialCard.vue'
import {
  mdiBellOutline,
  mdiCalculatorVariantOutline,
  mdiChevronLeft,
  mdiNeedle,
  mdiPencilOutline,
  mdiPlus,
} from '@/plugins/icons'

const props = defineProps<{ peptideKey: string }>()

const shelf = useShelfStore()
const protocols = useProtocolsStore()
const settings = useSettingsStore()
const log = useLogStore()
const confirm = useConfirmStore()
const notify = useNotifyStore()
const now = useNow()
const { entries } = useEntries()

const dialogOpen = ref(false)
const reminderOpen = ref(false)

const vials = computed(() => shelf.vialsOf(props.peptideKey))
const activeVials = computed(() => vials.value.filter((v) => v.status === 'active'))
const peptide = computed(() => findPeptide(props.peptideKey))
const name = computed(
  () =>
    protocols.products.find((p) => p.key === props.peptideKey)?.name ??
    peptide.value?.name ??
    vials.value[0]?.name ??
    '',
)

const protocol = computed(() => protocols.protocolFor(props.peptideKey))
const drawVial = computed(() =>
  protocol.value ? protocols.drawVialOf(protocol.value) : activeVials.value[0],
)
const lastDraw = computed(() => lastDrawFor(props.peptideKey, shelf.vials, shelf.draws))
const dueAt = computed(() =>
  protocol.value ? protocols.nextDueOf(protocol.value, now.value) : null,
)

const countdown = computed(() => {
  if (!protocol.value || dueAt.value === null) return null
  const gap = protocols.gapOf(protocol.value, dueAt.value)
  return {
    state: dueState(dueAt.value, gap, now.value),
    remaining: remainingFraction(dueAt.value, gap, now.value),
  }
})

const scheduleHeading = computed(() => {
  if (!protocol.value) return ''
  const text = scheduleText(protocol.value.schedule, formatTimeOfDay, weekdayName)
  return text.charAt(0).toUpperCase() + text.slice(1)
})

const dueLabel = computed(() => {
  if (!protocol.value || protocol.value.schedule.kind === 'asNeeded') return ''
  if (dueAt.value === null || !countdown.value) return 'No draw logged yet'
  return dueText(countdown.value.state)
})

const courseLabel = computed(() =>
  protocol.value ? courseText(protocol.value.course, now.value, localCalendar) : null,
)

const plannedLabel = computed(() =>
  protocol.value?.plannedDose ? `Planned: ${formatQuantity(protocol.value.plannedDose)}` : null,
)

const routeLabel = computed(() =>
  protocol.value && protocol.value.route !== 'subq'
    ? `Route: ${ROUTE_LABELS[protocol.value.route]}`
    : null,
)

const siteLabel = computed(() => {
  const p = protocol.value
  if (!p?.site || p.route === 'nasal') return null
  if (p.siteMode === 'fixed') return `Site: ${SITE_LABELS[p.site]} (fixed)`
  const next = protocols.nextSiteFor(p.key, p.route).nextInRotation ?? p.site
  return `Next site: ${SITE_LABELS[next]} (rotating)`
})

const lastText = computed(() => {
  const d = lastDraw.value
  if (!d) return null
  const vial = shelf.vialById(d.vialId)
  const from =
    vial && shelf.vialNumber(vial) !== undefined ? ` from ${shelf.displayName(vial)}` : ''
  return `${roundTo(d.dose.value, 4)} ${unitLabel(d.dose.unit)}${from}, ${formatDateTime(toEpochMs(d.takenAt))}`
})

const pkVial = computed(() => vials.value.find((v) => shelf.pkFor(v) !== null) ?? vials.value[0])
const levelGroup = computed(() => {
  if (!pkVial.value) return undefined
  const key = levelKey(pkVial.value)
  return shelf.levelGroups.find((g) => g.key === key)
})
const chartUnit = computed(
  () =>
    levelGroup.value?.unit ??
    lastDraw.value?.dose.unit ??
    pkVial.value?.typicalDose?.unit ??
    pkVial.value?.unit ??
    'mg',
)
const pooled = computed(() =>
  pkVial.value ? shelf.pooledDosesFor(pkVial.value, chartUnit.value) : { doses: [], vialCount: 0 },
)
const levelCaption = computed(() => {
  const g = levelGroup.value
  if (!g) return undefined
  return levelsCaption(g, unitLabel(g.unit))
})

const vialIds = computed(() => new Set(vials.value.map((v) => v.id)))
const drawIds = computed(
  () => new Set(shelf.draws.filter((d) => vialIds.value.has(d.vialId)).map((d) => d.id)),
)
const drawEntries = computed(() =>
  entries.value.filter((e) => e.kind === 'dose' && drawIds.value.has(e.id)),
)

const DAY_MS = 86_400_000
const CYCLE_CALENDAR_WEEKS = 12

const reminderOn = computed(
  () => remindersSupported && !!protocol.value && settings.reminderFor(protocol.value.id).enabled,
)

const reminderPlan = computed(() => {
  const p = protocol.value
  if (!p) {
    return {
      mode: 'days' as const,
      repeating: false,
      nextReminderAt: null as number | null,
      capped: false,
    }
  }
  const plan = reminderPlanFor({
    schedule: p.schedule,
    dueAt: dueAt.value,
    now: now.value,
    horizonDays: REMINDER_HORIZON_DAYS,
    cal: localCalendar,
  })
  const rule = settings.reminderFor(p.id)
  const { capped } = buildProtocolReminderPlan({
    protocols: protocols.protocols,
    hasVial: protocols.hasVial,
    nameFor: protocols.nameFor,
    nextDueOf: protocols.nextDueOf,
    reminderFor: settings.reminderFor,
    showNames: settings.reminders.showNames,
    now: now.value,
  })
  if (plan.mode === 'times') {
    const [next] = planAtTimes({
      subjectId: p.id,
      times: plan.times,
      rule,
      now: now.value,
      max: MAX_PENDING,
    })
    return { mode: 'times' as const, repeating: false, nextReminderAt: next?.at ?? null, capped }
  }
  if (plan.mode === 'days') {
    const [next] = planReminders({
      subjectId: p.id,
      days: plan.days,
      repeating: plan.repeating,
      rule,
      now: now.value,
      atLocalTime,
    })
    return {
      mode: 'days' as const,
      repeating: plan.repeating,
      nextReminderAt: next?.at ?? null,
      capped,
    }
  }
  return { mode: 'days' as const, repeating: false, nextReminderAt: null, capped }
})

const calendarSpec = computed<CalendarSpec>(() => {
  const p = protocol.value
  if (!p) return { kind: 'unsupported', message: 'Add a schedule first.' }
  const s = p.schedule
  if (s.kind === 'asNeeded') {
    return {
      kind: 'unsupported',
      message: 'As-needed schedules have no fixed times for a calendar.',
    }
  }
  if (s.kind === 'interval') {
    if (s.everyHours % 24 !== 0) {
      return {
        kind: 'unsupported',
        message: remindersSupported
          ? `Calendars can't repeat every ${s.everyHours} hours from your last dose. Use Notify me.`
          : `Calendars can't repeat every ${s.everyHours} hours from your last dose. Set fixed times on the schedule instead.`,
      }
    }
    if (dueAt.value === null) return { kind: 'needsDose' }
    const days = s.everyHours / 24
    const text = describeInterval(days)
    return {
      kind: 'atChosenTime',
      startDayMs: dueAt.value,
      recurrence: { kind: 'everyDays', days },
      description: `Repeats ${text}, from your last logged draw in PepCalc. If your draw day changes, add it again.`,
      summary: text,
    }
  }
  const from = dueAt.value !== null ? Math.max(now.value, dueAt.value) : now.value
  const matchesTime = (slotMs: number, hour: number, minute: number) => {
    const parts = localParts(slotMs)
    return parts.hour === hour && parts.minute === minute
  }
  if (s.kind === 'daily') {
    const daySlots = slots(s, from, from + 2 * DAY_MS, localCalendar)
    const starts = s.times
      .map((t) => {
        const startMs = daySlots.find((ms) => matchesTime(ms, t.hour, t.minute))
        return startMs !== undefined ? { startMs, timeLabel: formatTimeOfDay(t) } : null
      })
      .filter((x): x is { startMs: number; timeLabel: string } => x !== null)
    return {
      kind: 'fixedTimes',
      starts,
      recurrence: { kind: 'everyDays', days: 1 },
      description: 'Repeats every day, from your schedule in PepCalc.',
      summary: 'every day',
    }
  }
  if (s.kind === 'weekly') {
    const weekSlots = slots(s, from, from + 8 * DAY_MS, localCalendar)
    const starts = s.times
      .map((t) => {
        const startMs = weekSlots.find((ms) => matchesTime(ms, t.hour, t.minute))
        return startMs !== undefined ? { startMs, timeLabel: formatTimeOfDay(t) } : null
      })
      .filter((x): x is { startMs: number; timeLabel: string } => x !== null)
    const daysText = s.days.map((d) => weekdayName(d)).join(', ')
    return {
      kind: 'fixedTimes',
      starts,
      recurrence: { kind: 'weekdays', days: s.days },
      description: `Repeats every week (${daysText}), from your schedule in PepCalc.`,
      summary: `every week on ${daysText}`,
    }
  }
  const cycleSlots = slots(s, from, now.value + CYCLE_CALENDAR_WEEKS * 7 * DAY_MS, localCalendar)
  const starts = s.times
    .map((t) => {
      const startMs = cycleSlots.find((ms) => matchesTime(ms, t.hour, t.minute))
      return startMs !== undefined ? { startMs, timeLabel: formatTimeOfDay(t) } : null
    })
    .filter((x): x is { startMs: number; timeLabel: string } => x !== null)
  const dates = [...new Set(cycleSlots.map((ms) => fileDate(ms)))]
  return {
    kind: 'fixedTimes',
    starts,
    recurrence: { kind: 'dates', dates },
    description: `${s.onDays} days on, ${s.offDays} off, for the next 12 weeks in PepCalc.`,
    summary: '12 weeks of on-days',
  }
})

const dialogProducts = computed(() => [{ key: props.peptideKey, name: name.value }])

async function saveProtocol(input: NewProtocol) {
  if (protocol.value) {
    await protocols.updateProtocol(protocol.value.id, {
      schedule: input.schedule,
      plannedDose: input.plannedDose,
      course: input.course,
      route: input.route,
      site: input.site,
      siteMode: input.siteMode,
      notes: input.notes,
    })
    notify.show('Protocol saved')
  } else {
    await protocols.addProtocol(input)
    notify.show(`Protocol added for ${input.name}`)
  }
  dialogOpen.value = false
}

async function deleteProtocol(p: ProtocolRow) {
  const ok = await confirm.ask({
    title: `Delete the protocol for ${name.value}?`,
    text: 'Your vials and draws stay as they are.',
    confirmText: 'Delete',
    destructive: true,
  })
  if (!ok) return
  await protocols.deleteProtocol(p.id)
  dialogOpen.value = false
  notify.show('Protocol deleted')
}
</script>

<template>
  <div class="pc-page">
    <template v-if="vials.length">
      <header class="mb-4">
        <v-btn :to="{ name: 'stack' }" variant="text" :prepend-icon="mdiChevronLeft" class="mb-2">
          Stack
        </v-btn>
        <p class="pc-eyebrow">Peptide</p>
        <h1 class="pc-display text-headline-large">{{ name }}</h1>
        <p v-if="peptide?.summary" class="text-body-medium pc-muted mt-1">{{ peptide.summary }}</p>
      </header>

      <div class="peptide-layout">
        <div class="d-flex flex-column ga-4">
          <v-card>
            <v-card-item>
              <p class="pc-eyebrow">Schedule</p>
              <v-card-title v-if="protocol">{{ scheduleHeading }}</v-card-title>
            </v-card-item>
            <v-card-text class="pc-stack">
              <template v-if="protocol">
                <div v-if="dueLabel" class="peptide-due">
                  <DoseCountdown
                    v-if="countdown"
                    :state="countdown.state"
                    :remaining="countdown.remaining"
                  />
                  <p class="text-title-medium">{{ dueLabel }}</p>
                </div>
                <p v-if="plannedLabel || courseLabel" class="pc-muted pc-num">
                  {{ [plannedLabel, courseLabel].filter(Boolean).join(' · ') }}
                </p>
                <p v-if="routeLabel || siteLabel" class="pc-muted">
                  {{ [routeLabel, siteLabel].filter(Boolean).join(' · ') }}
                </p>
                <p v-if="lastText" class="pc-muted">
                  Last: <span class="pc-num">{{ lastText }}</span>
                </p>
                <p v-if="protocol.notes" class="text-body-small pc-muted">{{ protocol.notes }}</p>
              </template>
              <p v-else class="pc-muted">Set how often you take it.</p>

              <div class="d-flex flex-wrap ga-2">
                <v-btn
                  v-if="drawVial"
                  color="primary"
                  variant="flat"
                  :prepend-icon="mdiNeedle"
                  @click="log.start('dose', { vialId: drawVial.id })"
                >
                  Log a draw
                </v-btn>
                <v-btn
                  v-if="drawVial"
                  :to="{ name: 'calculator', query: { vial: drawVial.id } }"
                  :prepend-icon="mdiCalculatorVariantOutline"
                  variant="tonal"
                >
                  Calculate
                </v-btn>
                <v-btn
                  variant="text"
                  :prepend-icon="protocol ? mdiPencilOutline : mdiPlus"
                  @click="dialogOpen = true"
                >
                  {{ protocol ? 'Edit schedule' : 'Add a schedule' }}
                </v-btn>
              </div>
            </v-card-text>
          </v-card>

          <v-card v-if="protocol">
            <v-card-item>
              <v-card-title>Dose reminder</v-card-title>
            </v-card-item>
            <v-card-text class="pc-stack">
              <template v-if="reminderOn">
                <ReminderControls
                  :subject-id="protocol.id"
                  :mode="reminderPlan.mode"
                  :repeating="reminderPlan.repeating"
                  :has-due="dueAt !== null"
                  :next-reminder-at="reminderPlan.nextReminderAt"
                />
                <p v-if="reminderPlan.capped" class="text-body-small pc-muted">
                  Open PepCalc now and then to keep reminders coming.
                </p>
                <div class="pc-actions">
                  <v-btn variant="text" @click="reminderOpen = true">Reminder options</v-btn>
                </div>
              </template>
              <template v-else>
                <p class="pc-muted">
                  {{
                    remindersSupported
                      ? 'Get a notification when a dose is due, or add a calendar invite.'
                      : 'Add a dose schedule to your calendar.'
                  }}
                </p>
                <div class="pc-actions">
                  <v-btn
                    variant="tonal"
                    :prepend-icon="mdiBellOutline"
                    @click="reminderOpen = true"
                  >
                    Add reminder
                  </v-btn>
                </div>
              </template>
            </v-card-text>
          </v-card>

          <section class="pc-stack pc-stack--tight">
            <div class="d-flex flex-wrap align-center justify-space-between ga-2">
              <h2 class="pc-display text-title-large">Vials</h2>
              <v-btn
                :to="{
                  name: 'add-vial',
                  query: { from: props.peptideKey },
                }"
                variant="tonal"
                :prepend-icon="mdiPlus"
              >
                Add another vial
              </v-btn>
            </div>
            <VialCard
              v-for="vial in vials"
              :key="vial.id"
              :vial="vial"
              :balance="shelf.balanceOf(vial)"
              :title="shelf.displayName(vial)"
              :now="now"
            />
          </section>
        </div>

        <div class="d-flex flex-column ga-4">
          <PkPanel
            :source="peptide"
            :override="pkVial?.pkOverride ?? null"
            :doses="pooled.doses"
            :preview="null"
            :unit-label="unitLabel(chartUnit)"
            :now="now"
            :title="name"
            :caption="levelCaption"
          />

          <section class="pc-stack pc-stack--tight">
            <h2 class="pc-display text-title-large">Draws</h2>
            <EntriesTimeline :entries="drawEntries" :kinds="['dose']" />
          </section>
        </div>
      </div>

      <ProtocolDialog
        v-model="dialogOpen"
        :protocol="protocol ?? null"
        :products="dialogProducts"
        :name="name"
        @save="saveProtocol"
        @delete="deleteProtocol"
      />
      <AddReminderDialog
        v-if="protocol"
        v-model="reminderOpen"
        :subject-id="protocol.id"
        :name="name"
        :due-at="dueAt"
        :calendar="calendarSpec"
        :mode="reminderPlan.mode"
        :repeating="reminderPlan.repeating"
        :last-taken-at="lastDraw?.takenAt ?? null"
        :next-reminder-at="reminderPlan.nextReminderAt"
        :capped="reminderPlan.capped"
      />
    </template>

    <v-card v-else-if="shelf.loaded" variant="tonal">
      <v-card-text>
        This peptide is not on your shelf.
        <v-btn
          :to="{ name: 'add-vial', query: peptide ? { peptide: peptide.id } : {} }"
          variant="text"
          >Add a vial</v-btn
        >
      </v-card-text>
    </v-card>
  </div>
</template>

<style scoped>
.peptide-layout {
  display: grid;
  gap: 16px;
}

@media (min-width: 840px) {
  .peptide-layout {
    grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    align-items: start;
  }
}

.peptide-due {
  display: flex;
  align-items: center;
  gap: 16px;
}
</style>
