<script setup lang="ts">
import { computed, ref, watch, type ComponentPublicInstance } from 'vue'
import { useSheetSwipe } from '@/composables/useSheetSwipe'

/** Bottom sheet with a top drag handle and swipe-down dismissal across touch and pointer devices. */
defineProps<{
  maxWidth?: string | number
  scrollable?: boolean
  ariaLabelledby?: string
}>()

const open = defineModel<boolean>({ required: true })

const cardRef = ref<ComponentPublicInstance | HTMLElement | null>(null)
const cardEl = computed<HTMLElement | null>(() => {
  const raw = cardRef.value
  if (!raw) return null
  if (raw instanceof HTMLElement) return raw
  return raw.$el instanceof HTMLElement ? raw.$el : null
})

const swipe = useSheetSwipe(cardEl, () => {
  open.value = false
})

watch(
  open,
  (isOpen) => {
    if (isOpen) swipe.actions.reset()
  },
  { flush: 'sync' },
)
</script>

<template>
  <v-bottom-sheet
    v-model="open"
    :max-width="maxWidth ?? 520"
    :scrollable="scrollable"
    :aria-labelledby="ariaLabelledby"
    @after-leave="swipe.actions.reset"
  >
    <v-card
      ref="cardRef"
      :class="{ 'pc-sheet-dragging': swipe.state.dragging }"
      :style="swipe.state.offsetY > 0 ? { translate: `0 ${swipe.state.offsetY}px` } : undefined"
    >
      <div class="sheet-grabber" data-sheet-handle aria-hidden="true">
        <span class="sheet-grabber__bar" />
      </div>
      <slot />
    </v-card>
  </v-bottom-sheet>
</template>

<style scoped>
.sheet-grabber {
  display: flex;
  justify-content: center;
  padding: 10px 0 2px;
  flex: none;
  touch-action: none;
  cursor: grab;
}

.sheet-grabber__bar {
  width: 36px;
  height: 4px;
  border-radius: var(--pc-radius-pill);
  background-color: var(--pc-divider-strong);
}
</style>
