import { describe, expect, it } from 'vitest'
import {
  adviseNasalDiluent,
  DEFAULT_SPRAYER_ID,
  findSprayer,
  isSprayerId,
  NASAL_SPRAYERS,
  readNasalSpray,
  shortlistNasal,
  sprayLabel,
} from '@/domain/nasal'
import { concentrationOf, drawVolumeMl } from '@/domain/reconstitution'

describe('nasal spray arithmetic', () => {
  it('computes exact sprays and dose per spray for 10 mg in 10 mL on a 0.1 mL pump', () => {
    const sprayer = findSprayer(DEFAULT_SPRAYER_ID)
    const c = concentrationOf({ value: 10, unit: 'mg' }, 10)
    const volumeMl = drawVolumeMl({ value: 200, unit: 'mcg' }, c)
    const r = readNasalSpray(volumeMl, c, 10, 'mcg', sprayer)

    expect(r.sprays).toBeCloseTo(2, 9)
    expect(r.nearestWholeSprays).toBe(2)
    expect(r.isWholeSprays).toBe(true)
    expect(r.belowOneSpray).toBe(false)
    expect(r.dosePerSpray).toEqual({ value: 100, unit: 'mcg' })
    expect(r.spraysPerBottle).toBe(100)
    expect(sprayLabel(1)).toBe('1 spray')
    expect(sprayLabel(2)).toBe('2 sprays')
    expect(sprayLabel(2.5)).toBe('2.5 sprays')
  })

  it('flags fractional sprays and sub-one-spray doses', () => {
    const sprayer = findSprayer('spray-0.1ml')
    const c = concentrationOf({ value: 10, unit: 'mg' }, 10)

    const fractional = readNasalSpray(
      drawVolumeMl({ value: 250, unit: 'mcg' }, c),
      c,
      10,
      'mcg',
      sprayer,
    )
    expect(fractional.sprays).toBeCloseTo(2.5, 9)
    expect(fractional.isWholeSprays).toBe(false)
    expect(fractional.belowOneSpray).toBe(false)

    const tiny = readNasalSpray(drawVolumeMl({ value: 50, unit: 'mcg' }, c), c, 10, 'mcg', sprayer)
    expect(tiny.belowOneSpray).toBe(true)
    expect(tiny.isWholeSprays).toBe(false)
  })

  it('recognises sprayer ids and falls back to the standard 0.1 mL pump', () => {
    for (const s of NASAL_SPRAYERS) {
      expect(isSprayerId(s.id)).toBe(true)
      expect(findSprayer(s.id)).toBe(s)
    }
    expect(isSprayerId('u100-1ml')).toBe(false)
    expect(findSprayer('unknown').id).toBe('spray-0.1ml')
  })
})

describe('adviseNasalDiluent', () => {
  it('recommends 10 mL (2 sprays of 100 mcg) for 10 mg vial at 200 mcg in a 10 mL bottle', () => {
    const advice = adviseNasalDiluent({
      vial: { value: 10, unit: 'mg' },
      lowDose: { value: 200, unit: 'mcg' },
      highDose: { value: 200, unit: 'mcg' },
      sprayer: findSprayer('spray-0.1ml'),
      bottleCapacityMl: 10,
    })
    expect(advice.problem).toBeNull()
    expect(advice.ranked[0]?.waterMl).toBe(10)
    expect(advice.ranked[0]?.low.sprays).toBeCloseTo(2, 9)
    expect(advice.ranked[0]?.low.dosePerSpray).toEqual({ value: 100, unit: 'mcg' })
    expect(advice.ranked[0]?.sprayFit).toBe('on')
    expect(shortlistNasal(advice).map((o) => o.waterMl)).toContain(5)
    expect(shortlistNasal(advice).map((o) => o.waterMl)).toContain(10)
  })

  it('reports when a dose exceeds the vial', () => {
    const advice = adviseNasalDiluent({
      vial: { value: 10, unit: 'mg' },
      lowDose: { value: 15, unit: 'mg' },
      highDose: { value: 15, unit: 'mg' },
      sprayer: findSprayer('spray-0.1ml'),
      bottleCapacityMl: 10,
    })
    expect(advice.problem).toBe('more-than-vial')
  })
})
