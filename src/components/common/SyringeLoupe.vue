<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from 'vuetify'
import type { LoupeAnchor } from '@/composables/useSyringeScrub'

/**
 * A round magnifying lens held above the finger while the draw is dragged. The default slot is
 * the syringe itself, drawn again close up; the reading and its dose ride on the rim.
 */
const props = defineProps<{
  anchor: LoupeAnchor
  reading: string
  /** The dose this draw holds. */
  detail?: string
}>()

const LENS = 176
// The reading tag hangs this far below the rim.
const TAG_DROP = 16
const GAP = 4

const theme = useTheme()

const position = computed(() => {
  const left = Math.max(8, Math.min(props.anchor.x - LENS / 2, window.innerWidth - LENS - 8))
  const above = props.anchor.top - LENS - TAG_DROP - GAP
  return {
    left: `${left}px`,
    top: `${above >= 8 ? above : props.anchor.bottom + GAP}px`,
    width: `${LENS}px`,
  }
})
</script>

<template>
  <Teleport to="body">
    <div class="pc-loupe" :class="theme.themeClasses.value" :style="position" aria-hidden="true">
      <div class="pc-loupe__lens" :style="{ width: `${LENS}px`, height: `${LENS}px` }">
        <slot />
      </div>
      <p class="pc-loupe__tag">
        <span class="pc-num">{{ reading }}</span>
        <span v-if="detail" class="pc-loupe__detail pc-num">{{ detail }}</span>
      </p>
    </div>
  </Teleport>
</template>

<style scoped>
.pc-loupe {
  position: fixed;
  z-index: 3000;
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
  transform-origin: 50% 100%;
  animation: pc-loupe-in 140ms var(--pc-ease-standard);
}

@keyframes pc-loupe-in {
  from {
    opacity: 0;
    transform: scale(0.6) translateY(24px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pc-loupe {
    animation: none;
  }
}

.pc-loupe__lens {
  position: relative;
  overflow: hidden;
  border-radius: 50%;
  background: var(--pc-surface);
  /* A thin metal bezel around the glass, and the shadow the lens casts on the page. */
  border: 3px solid var(--pc-syringe-plunger);
  box-shadow:
    0 0 0 1px var(--pc-syringe-ink),
    var(--pc-shadow-lg);
}

/* Glass: a soft highlight up and left, and the edge darkening every real lens has. */
.pc-loupe__lens::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background:
    radial-gradient(
      circle at 32% 24%,
      color-mix(in srgb, var(--pc-syringe-glint) 70%, transparent) 0,
      transparent 34%
    ),
    radial-gradient(
      circle,
      transparent 58%,
      color-mix(in srgb, var(--pc-syringe-ink) 26%, transparent) 100%
    );
}

.pc-loupe__tag {
  position: relative;
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: -14px 0 0;
  padding: 3px 12px;
  border-radius: 999px;
  background: var(--pc-surface);
  border: 1px solid var(--pc-divider-strong);
  box-shadow: var(--pc-shadow-sm);
  color: var(--pc-text-1);
  font-family: var(--pc-font);
  font-size: 1rem;
  font-weight: 700;
  white-space: nowrap;
}

.pc-loupe__detail {
  color: var(--pc-text-2);
  font-size: 0.875rem;
  font-weight: 600;
}
</style>
