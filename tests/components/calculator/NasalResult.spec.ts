import { describe, expect, it } from 'vitest'
import { mountWithVuetify } from '../../helpers'
import NasalResult from '@/components/calculator/NasalResult.vue'
import { findSprayer, NASAL_SPRAYERS, readNasalSpray } from '@/domain/nasal'
import { planDraw } from '@/domain/reconstitution'

describe('NasalResult', () => {
  it('displays spray count, dose per spray, and emits volume when choosing whole sprays', async () => {
    const vial = { value: 10, unit: 'mg' as const }
    const dose = { value: 200, unit: 'mcg' as const }
    const diluentMl = 10
    const plan = planDraw(vial, diluentMl, dose)
    const sprayer = findSprayer('spray-0.1ml')
    const reading = readNasalSpray(plan.volumeMl, plan.concentration, diluentMl, 'mcg', sprayer)
    const allReadings = NASAL_SPRAYERS.map((s) =>
      readNasalSpray(plan.volumeMl, plan.concentration, diluentMl, 'mcg', s),
    )

    const wrapper = mountWithVuetify(NasalResult, {
      props: {
        sprayerId: sprayer.id,
        plan,
        reading,
        allReadings,
        warnings: [],
        componentDoses: [],
        dose,
      },
    })

    expect(wrapper.get('[data-testid="nasal-headline"]').text()).toContain('2')
    expect(wrapper.text()).toContain('100 mcg per spray')
    expect(wrapper.text()).toContain('100')

    const threeBtn = wrapper.findAll('button').find((b) => b.text().trim() === '3 sprays')!
    await threeBtn.trigger('click')
    expect(wrapper.emitted('draw')?.[0]).toEqual([0.30000000000000004])
  })
})
