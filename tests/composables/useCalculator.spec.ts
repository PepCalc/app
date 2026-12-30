import { describe, expect, it } from 'vitest'
import { useCalculator } from '@/composables/useCalculator'

describe('useCalculator', () => {
  it('computes the semaglutide default draw', () => {
    const calc = useCalculator({ peptideId: 'semaglutide' })
    expect(calc.plan.value?.volumeMl).toBeCloseTo(0.15, 9)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(15, 9)
  })

  it('converts the dose when the user switches mg to mcg', () => {
    const calc = useCalculator({ peptideId: 'semaglutide' })
    calc.actions.setDoseUnit('mcg')
    expect(calc.state.doseValue).toBe(250)
    expect(calc.plan.value?.volumeMl).toBeCloseTo(0.15, 9)
  })

  it('takes the new peptide defaults without converting them', () => {
    const calc = useCalculator({ peptideId: 'semaglutide' })
    calc.actions.selectPeptide('bpc-157')
    expect(calc.state.doseUnit).toBe('mcg')
    expect(calc.state.doseValue).toBe(250)
  })

  it('computes a draw immediately for GLOW and converts when switching Dose by', () => {
    const calc = useCalculator({ peptideId: 'glow' })
    expect(calc.state.doseBy).toBe(0)
    expect(calc.state.doseValue).toBe(1)
    expect(calc.state.doseUnit).toBe('mg')
    expect(calc.dose.value?.value).toBeCloseTo(1.4, 9)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(6, 9)
    expect(calc.solutionColor.value).toBe('blue')
    expect(calc.componentDoses.value.map((c) => Math.round(c.dose.value))).toEqual([1000, 200, 200])

    calc.actions.setDoseBy(1)
    expect(calc.state.doseUnit).toBe('mcg')
    expect(calc.state.doseValue).toBeCloseTo(200, 9)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(6, 9)

    calc.state.doseValue = 250
    expect(calc.reading.value?.scaleValue).toBeCloseTo(7.5, 9)
    expect(calc.componentDoses.value.map((c) => Math.round(c.dose.value))).toEqual([1250, 250, 250])
  })

  it('splits a KLOW dose into its components', () => {
    const calc = useCalculator({ peptideId: 'klow' })
    // Default KLOW doses by GHK-Cu 1 mg -> 1.6 mg total blend -> 6 units.
    expect(calc.reading.value?.scaleValue).toBeCloseTo(6, 9)
    calc.actions.setDoseBy(null)
    calc.state.doseValue = 8
    expect(calc.componentDoses.value.map((c) => c.dose.value)).toEqual([5000, 1000, 1000, 1000])
  })

  it('computes a draw immediately for Wolverine Blend by BPC-157', () => {
    const calc = useCalculator({ peptideId: 'wolverine-blend' })
    expect(calc.state.doseBy).toBe(0)
    expect(calc.state.doseValue).toBe(250)
    expect(calc.state.doseUnit).toBe('mcg')
    expect(calc.reading.value?.scaleValue).toBeCloseTo(15, 9)
    expect(calc.componentDoses.value.map((c) => Math.round(c.dose.value))).toEqual([250, 250])
  })

  it('reports an IU/mass mismatch instead of computing', () => {
    const calc = useCalculator({
      peptideId: 'custom',
      vialAmount: 10,
      vialUnit: 'mg',
      diluentMl: 1,
    })
    calc.state.doseUnit = 'iu'
    calc.state.doseValue = 5
    expect(calc.plan.value).toBeNull()
    expect(calc.error.value).toMatch(/IU and mass/)
  })

  it('does not warn about a draw that falls between marks', () => {
    const { warnings, reading } = useCalculator({
      peptideId: 'bpc-157',
      vialAmount: 5,
      diluentMl: 2,
      doseValue: 0.0312,
      doseUnit: 'mg',
    })
    expect(reading.value!.tickRoundingError).toBeGreaterThan(0.05)
    expect(warnings.value).toEqual([])
  })

  it('defaults to Tirzepatide with a valid draw and clear liquid', () => {
    const calc = useCalculator()
    expect(calc.state.peptideId).toBe('tirzepatide')
    expect(calc.reading.value?.scaleValue).toBeCloseTo(75, 9)
    expect(calc.solutionColor.value).toBe('clear')
  })

  it('identifies blue liquid for copper peptides and blends', () => {
    const calc = useCalculator({ peptideId: 'ghk-cu' })
    expect(calc.solutionColor.value).toBe('blue')
    calc.actions.selectPeptide('glow')
    expect(calc.solutionColor.value).toBe('blue')
    calc.actions.selectPeptide('ahk-cu')
    expect(calc.solutionColor.value).toBe('blue')
    calc.actions.selectPeptide('wolverine-blend')
    expect(calc.solutionColor.value).toBe('clear')
  })

  it('supports creating a custom single peptide and a custom blend', () => {
    const calc = useCalculator()
    calc.actions.selectCustom({ name: 'Epitalon', vialUnit: 'mg', vialAmount: 10 })
    expect(calc.state.peptideId).toBe('custom')
    expect(calc.state.customName).toBe('Epitalon')
    expect(calc.state.vialAmount).toBe(10)
    expect(calc.isBlend.value).toBe(false)

    calc.actions.selectCustomBlend({
      name: 'Copper Recovery',
      components: [
        { name: 'GHK-Cu', amountMg: 50, peptideId: 'ghk-cu' },
        { name: 'BPC-157', amountMg: 10, peptideId: 'bpc-157' },
      ],
    })
    expect(calc.isBlend.value).toBe(true)
    expect(calc.state.vialAmount).toBe(60)
    expect(calc.state.diluentMl).toBe(5)
    expect(calc.solutionColor.value).toBe('blue')
    // Starts with a live draw from GHK-Cu 1 mg -> 1.2 mg total blend -> 10 units on 5 mL.
    expect(calc.reading.value?.scaleValue).toBeCloseTo(10, 9)
    calc.actions.setDoseBy(null)
    calc.state.doseValue = 6
    expect(calc.componentDoses.value.map((c) => c.dose.value)).toEqual([5000, 1000])

    // A custom blend with no catalog components reports only the dose as missing and supports dosing by component.
    calc.actions.selectCustomBlend({
      name: 'Custom Mix',
      components: [
        { name: 'Alpha', amountMg: 10, peptideId: null },
        { name: 'Beta', amountMg: 10, peptideId: null },
      ],
    })
    expect(calc.missingInputs.value).toEqual(['dose'])
    calc.actions.setDoseBy(0)
    calc.state.doseValue = 2
    expect(calc.dose.value?.value).toBeCloseTo(4, 9)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(60, 9)
  })

  it('offers another syringe only when its marks are finer', () => {
    const input = { vialAmount: 5, diluentMl: 2, doseValue: 0.25, doseUnit: 'mg' } as const
    const u100 = useCalculator({ ...input, syringeId: 'u100-1ml' })
    expect(u100.betterSyringe.value).toBeNull()
    const luer = useCalculator({ ...input, syringeId: 'luer-3ml' })
    expect(luer.betterSyringe.value?.id).toBe('luer-1ml')
  })

  it('sets the dose from a draw, the reverse of the calculator', () => {
    const calc = useCalculator({ peptideId: 'semaglutide' })
    calc.actions.setDrawMl(0.3)
    expect(calc.state.doseValue).toBe(0.5)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(30, 9)
    calc.actions.setDoseUnit('mcg')
    calc.actions.setDrawMl(0.1)
    expect(calc.state.doseValue).toBe(166.7)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(10, 2)
  })

  it('gives a blend dosed by one ingredient its share of the draw', () => {
    const calc = useCalculator({ peptideId: 'glow' })
    calc.actions.setDoseBy(1)
    calc.actions.setDrawMl(0.075)
    expect(calc.state.doseValue).toBe(250)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(7.5, 6)
    calc.actions.setDoseBy(0)
    calc.actions.setDrawMl(0.37)
    expect(calc.state.doseValue).toBe(6.167)
    expect(calc.reading.value?.scaleValue).toBeCloseTo(37, 2)
  })

  it('supports SS-31 50 mg, MOTS-c 40 mg, and NAD+ 1000 mg including 3 mL suggestion', () => {
    const ss31 = useCalculator({ peptideId: 'ss-31', vialAmount: 50, diluentMl: 5, doseValue: 4 })
    expect(ss31.reading.value?.scaleValue).toBeCloseTo(40, 9)

    const motsc = useCalculator({ peptideId: 'mots-c', vialAmount: 40, diluentMl: 2, doseValue: 5 })
    expect(motsc.reading.value?.scaleValue).toBeCloseTo(25, 9)

    const nad = useCalculator({
      peptideId: 'nad-plus',
      vialAmount: 1000,
      diluentMl: 10,
      doseValue: 200,
    })
    expect(nad.reading.value?.fits).toBe(false)
    expect(nad.betterSyringe.value?.id).toBe('luer-3ml')
  })

  it('switches N-Acetyl Semax Amidate to nasal spray, flags fractional sprays, and reverses sprays', () => {
    const calc = useCalculator({ peptideId: 'n-acetyl-semax-amidate' })
    expect(calc.availableRoutes.value).toEqual(['subq', 'nasal'])
    expect(calc.state.vialAmount).toBe(10)

    calc.actions.setRoute('nasal')
    expect(calc.state.diluentMl).toBe(10)
    calc.state.doseValue = 200
    expect(calc.nasalReading.value?.sprays).toBeCloseTo(2, 9)
    expect(calc.nasalReading.value?.dosePerSpray).toEqual({ value: 100, unit: 'mcg' })
    expect(calc.warnings.value).toEqual([])

    calc.state.doseValue = 250
    expect(calc.warnings.value.map((w) => w.text).join(' ')).toMatch(/2 sprays = 200 mcg/)

    calc.actions.setDrawMl(0.3)
    expect(calc.state.doseValue).toBe(300)
    expect(calc.nasalReading.value?.sprays).toBeCloseTo(3, 9)
  })

  it('loads a shelf vial, locks composition fields, and warns when dose exceeds remaining supply', () => {
    const calc = useCalculator({ peptideId: 'tirzepatide' })
    expect(calc.isLocked.value).toBe(false)
    expect(calc.concentration.value?.perMl).toBeCloseTo(10 / 3, 6)

    calc.actions.loadVial({
      id: 'vial-1',
      peptideId: 'semaglutide',
      name: 'Semaglutide',
      route: 'subq',
      amount: 5,
      unit: 'mg',
      diluentMl: 2,
      components: null,
      dose: { value: 0.5, unit: 'mg' },
      deviceId: 'u100-0.5ml',
    })

    expect(calc.isLocked.value).toBe(true)
    expect(calc.state.vialAmount).toBe(5)
    expect(calc.state.diluentMl).toBe(2)
    expect(calc.state.syringeId).toBe('u100-0.5ml')
    expect(calc.reading.value?.scaleValue).toBeCloseTo(20, 9)

    // Locked actions do not mutate vial identity, route, contents, or water.
    calc.actions.selectPeptide('bpc-157')
    calc.actions.setVialAmount(10)
    calc.actions.setDiluentMl(5)
    calc.actions.setRoute('im')
    expect(calc.state.peptideId).toBe('semaglutide')
    expect(calc.state.vialAmount).toBe(5)
    expect(calc.state.diluentMl).toBe(2)
    expect(calc.state.route).toBe('subq')

    // Remaining supply alert appears when dose exceeds what is left in the vial.
    calc.actions.setRemainingSupply({ amount: 0.25, unit: 'mg', volumeMl: 0.1 })
    expect(calc.warnings.value.map((w) => w.text)).toContain(
      'This dose exceeds the 0.25 mg left in this vial.',
    )

    calc.actions.setDoseValue(0.25)
    expect(calc.warnings.value).toEqual([])

    calc.actions.clearDose()
    expect(calc.dose.value).toBeNull()
    expect(calc.concentration.value?.perMl).toBeCloseTo(2.5, 9)

    calc.actions.unlockVial()
    expect(calc.isLocked.value).toBe(false)
    calc.actions.selectPeptide('bpc-157')
    expect(calc.state.peptideId).toBe('bpc-157')
  })
})
