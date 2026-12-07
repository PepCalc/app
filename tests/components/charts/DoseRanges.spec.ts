import { describe, expect, it } from 'vitest'
import DoseRanges from '@/components/charts/DoseRanges.vue'
import type { RangeNote } from '@/composables/useDoseBands'
import { mountWithVuetify } from '../../helpers'

const source = { kind: 'label' as const, citation: 'ZEPBOUND label, section 2' }
const tirz: RangeNote = {
  key: 'tirz',
  label: 'Tirzepatide injection',
  ranges: [
    { text: 'Up to 4.9 mg', slot: 1 },
    { text: '5 mg and up', slot: 4 },
  ],
  sources: [source],
}

describe('DoseRanges', () => {
  it('lists each range with an aria-hidden swatch in its hue', () => {
    const wrapper = mountWithVuetify(DoseRanges, { props: { notes: [tirz] } })
    const list = wrapper.find('ul[aria-label="Tirzepatide injection dose ranges"]')
    const rows = list.findAll('li')
    expect(rows.map((r) => r.text())).toEqual(['Up to 4.9 mg', '5 mg and up'])
    const swatches = list.findAll('.pc-swatch')
    expect(swatches[0]!.attributes('aria-hidden')).toBe('true')
    expect(swatches[0]!.classes()).toContain('pc-swatch--dose-2')
    expect(swatches[1]!.classes()).toContain('pc-swatch--dose-5')
    expect(wrapper.text()).toContain('ZEPBOUND label, section 2')
  })

  it('names the medicine only when more than one is listed, and cites a shared source once', () => {
    const one = mountWithVuetify(DoseRanges, { props: { notes: [tirz] } })
    expect(one.text()).not.toContain('Tirzepatide injection')
    const sema = { ...tirz, key: 'sema', label: 'Semaglutide injection' }
    const two = mountWithVuetify(DoseRanges, { props: { notes: [tirz, sema] } })
    expect(two.text()).toContain('Tirzepatide injection')
    expect(two.text()).toContain('Semaglutide injection')
    expect(two.text().split('ZEPBOUND label, section 2')).toHaveLength(2)
  })

  it('explains shade alone for a medicine without ranges', () => {
    const wrapper = mountWithVuetify(DoseRanges, { props: { notes: [] } })
    expect(wrapper.text()).toContain('Shade steps up with the dose.')
    expect(wrapper.text()).not.toContain('dose range')
  })
})
