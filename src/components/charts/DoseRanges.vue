<script setup lang="ts">
import { computed } from 'vue'
import type { RangeNote } from '@/composables/useDoseBands'
import SourceList from '@/components/common/SourceList.vue'

/**
 * What the dose colours on the trend line mean: each medicine's dose ranges with a swatch in the
 * range's hue, and where the ranges come from. Sits inside the chart's notes; the pills on the
 * line already name each dose.
 */
const props = defineProps<{ notes: RangeNote[] }>()

const sources = computed(() => {
  const seen = new Set<string>()
  return props.notes
    .flatMap((n) => n.sources)
    .filter((s) => {
      const id = `${s.kind}\0${s.citation}`
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
})
</script>

<template>
  <p class="text-body-small pc-muted">Labels mark each dose change.</p>
  <p class="text-body-small pc-muted">
    {{
      notes.length
        ? 'Colour shows the dose range. Shade steps up with the dose.'
        : 'Shade steps up with the dose.'
    }}
  </p>
  <div v-for="note in notes" :key="note.key">
    <p v-if="notes.length > 1" class="text-body-small pc-muted">{{ note.label }}</p>
    <ul class="pc-dose-ranges" :aria-label="`${note.label} dose ranges`">
      <li v-for="range in note.ranges" :key="range.text">
        <span :class="['pc-swatch', `pc-swatch--dose-${range.slot + 1}`]" aria-hidden="true" />
        {{ range.text }}
      </li>
    </ul>
  </div>
  <SourceList v-if="sources.length" flat :sources="sources" />
</template>

<style scoped>
.pc-dose-ranges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  padding: 0;
  margin: 0;
  list-style: none;
  font-size: 0.8125rem;
  color: var(--pc-text-2);
}

.pc-dose-ranges li {
  display: inline-flex;
  align-items: center;
}
</style>
