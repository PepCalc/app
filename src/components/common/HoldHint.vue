<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

/**
 * Wraps content with a rationale shown on a long press (touch), on hover (mouse) or on keyboard
 * focus, with no visible cue. A hint only explains: anything needed to act safely stays on
 * screen. Screen readers read the text in place. Vuetify's own triggers stay off because a tap
 * fires focus and hover too, which would show the hint on every tap.
 */
defineProps<{ text: string }>()

const HOLD_MS = 500
const LINGER_MS = 2500

const shown = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

function clear() {
  clearTimeout(timer)
  timer = undefined
}

function show() {
  clear()
  shown.value = true
}

function hide() {
  clear()
  shown.value = false
}

function onPointerDown(event: PointerEvent) {
  if (event.pointerType !== 'touch') return
  clear()
  timer = setTimeout(() => {
    shown.value = true
    timer = undefined
  }, HOLD_MS)
}

/** A short tap never shows the hint; after a hold it lingers long enough to read. */
function onPointerEnd(event: PointerEvent) {
  if (event.pointerType !== 'touch') return
  clear()
  if (shown.value) timer = setTimeout(hide, LINGER_MS)
}

function onFocusIn(event: FocusEvent) {
  if ((event.target as HTMLElement).matches(':focus-visible')) show()
}

onBeforeUnmount(clear)
</script>

<template>
  <v-tooltip
    v-model="shown"
    :open-on-hover="false"
    :open-on-focus="false"
    :open-on-click="false"
    location="top"
    max-width="280"
  >
    <template #activator="{ props: activator }">
      <div
        v-bind="activator"
        class="hold-hint"
        @pointerdown="onPointerDown"
        @pointerup="onPointerEnd"
        @pointercancel="onPointerEnd"
        @pointerenter="$event.pointerType === 'mouse' && show()"
        @pointerleave="$event.pointerType === 'mouse' && hide()"
        @focusin="onFocusIn"
        @focusout="hide"
        @contextmenu.prevent
      >
        <slot />
        <span class="d-sr-only">{{ text }}</span>
      </div>
    </template>
    {{ text }}
  </v-tooltip>
</template>

<style scoped>
/* A hold selects text and opens the callout on Android and iOS; the hold is the hint's. */
.hold-hint {
  /* The hint points at the content, not across the row. */
  width: fit-content;
  -webkit-touch-callout: none;
  user-select: none;
}
</style>
