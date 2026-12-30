import { computed, reactive, watch } from 'vue'
import {
  comfortCaps,
  DEFAULT_PEPTIDE_ID,
  findPeptide,
  findSyringe,
  injectionSiteConcerns,
  solutionColorFor,
  syringeCatalog,
} from '@/data'
import type { CatalogPeptide, SolutionColor } from '@/domain/catalog'
import {
  blendDoseFromComponent,
  blendTotalMg,
  splitBlendDose,
  type BlendComponent,
} from '@/domain/blend'
import {
  DEFAULT_SPRAYER_ID,
  findSprayer,
  isSprayerId,
  NASAL_SPRAYERS,
  readNasalSpray,
  sprayLabel,
  type NasalReading,
} from '@/domain/nasal'
import {
  concentrationOf,
  doseForVolume,
  InvalidInputError,
  planDraw,
  type Concentration,
  type DrawPlan,
} from '@/domain/reconstitution'
import {
  defaultRouteFor,
  isInjectableRoute,
  routesForPeptide,
  type AdministrationRoute,
} from '@/domain/routes'
import {
  readSyringe,
  scaleLabel,
  suggestSyringe,
  type SyringeReading,
  type SyringeSpec,
} from '@/domain/syringe'
import { gentleWaterMl, syringeTopUp } from '@/domain/diluent'
import {
  areCompatible,
  convert,
  doseUnitsFor,
  formatQuantity,
  IncompatibleUnitsError,
  roundTo,
  type AmountUnit,
  type MassUnit,
  type Quantity,
} from '@/domain/units'

export const CUSTOM_PEPTIDE = 'custom'

export interface CustomPeptideChoice {
  name: string
  vialUnit: AmountUnit
  vialAmount: number | null
}

export interface CustomBlendChoice {
  name: string
  components: BlendComponent[]
}

export interface LoadedVialInput {
  id: string
  peptideId: string | null
  name: string
  route: AdministrationRoute
  amount: number
  unit: AmountUnit
  diluentMl: number
  components: readonly BlendComponent[] | null
  dose?: Quantity | null
  deviceId?: string | null
}

export interface RemainingSupply {
  amount: number
  unit: AmountUnit
  volumeMl: number
}

export interface CalculatorInput {
  peptideId: string
  customName: string
  route: AdministrationRoute
  vialAmount: number | null
  vialUnit: AmountUnit
  diluentMl: number | null
  doseValue: number | null
  doseUnit: AmountUnit
  /** Index into `components` when dosing a blend by one ingredient, or null for the whole vial. */
  doseBy: number | null
  syringeId: string
  sprayerId: string
  components: BlendComponent[]
  /** Shelf vial id when locked to an existing vial; null in scratch/new-vial mode. */
  lockedVialId: string | null
  /** Remaining peptide and liquid in the locked shelf vial, if known. */
  remainingSupply: RemainingSupply | null
}

export interface CalculatorWarning {
  tone: 'notice' | 'alert'
  text: string
}

/**
 * Starting dose for a blend: use the first component with sourced catalog doses so blends like
 * GLOW, KLOW, Wolverine Blend, or custom mixes with catalog ingredients show a draw immediately.
 * Falls back to an empty total-blend dose when no component has sourced doses.
 */
function defaultBlendDose(
  components: readonly BlendComponent[],
  fallbackUnit: AmountUnit = 'mg',
): Pick<CalculatorInput, 'doseBy' | 'doseUnit' | 'doseValue'> {
  for (let i = 0; i < components.length; i++) {
    const c = components[i]!
    const doses = c.amountMg > 0 ? findPeptide(c.peptideId)?.doses : null
    if (doses?.values.length) {
      return { doseBy: i, doseUnit: doses.unit, doseValue: doses.values[0]! }
    }
  }
  return { doseBy: null, doseUnit: fallbackUnit, doseValue: null }
}

function defaultsFor(peptide: CatalogPeptide | undefined): Partial<CalculatorInput> {
  if (!peptide) {
    return { route: 'subq', vialUnit: 'mg', doseUnit: 'mg', doseBy: null, components: [] }
  }
  const components = peptide.components?.map((c) => ({ ...c })) ?? []
  const route = defaultRouteFor(peptide)
  const doseDefaults =
    peptide.kind === 'blend' && components.length > 1
      ? defaultBlendDose(components, peptide.defaultDoseUnit)
      : {
          doseBy: null,
          doseUnit: peptide.doses?.unit ?? peptide.defaultDoseUnit,
          doseValue: peptide.doses?.values[0] ?? null,
        }
  const presets =
    route === 'nasal' ? (peptide.nasalDiluentMl?.values ?? [5, 10]) : peptide.diluentMl.values
  return {
    route,
    vialUnit: peptide.vialUnit,
    vialAmount: peptide.vialSizes.values[0] ?? null,
    diluentMl:
      route === 'nasal' ? (presets[0] ?? 10) : presets.includes(3) ? 3 : (presets[0] ?? null),
    ...doseDefaults,
    components,
  }
}

/**
 * Calculator state and every derived figure. Pure arithmetic lives in domain/; this composable
 * only wires inputs to it and turns domain errors into user-facing messages.
 */
export function useCalculator(initial: Partial<CalculatorInput> = {}) {
  const firstPeptide = initial.peptideId ?? DEFAULT_PEPTIDE_ID
  const state = reactive<CalculatorInput>({
    peptideId: firstPeptide,
    customName: '',
    route: 'subq',
    vialAmount: null,
    vialUnit: 'mg',
    diluentMl: null,
    doseValue: null,
    doseUnit: 'mg',
    doseBy: null,
    syringeId: syringeCatalog.defaultSyringeId,
    sprayerId: DEFAULT_SPRAYER_ID,
    components: [],
    lockedVialId: null,
    remainingSupply: null,
    ...defaultsFor(findPeptide(firstPeptide)),
    ...initial,
  })

  const isLocked = computed(() => state.lockedVialId !== null)

  const peptide = computed(() => findPeptide(state.peptideId))
  const isBlend = computed(() => peptide.value?.kind === 'blend' || state.components.length > 1)
  const availableRoutes = computed<readonly AdministrationRoute[]>(() => {
    if (!peptide.value && isBlend.value) return ['subq', 'im']
    return routesForPeptide(peptide.value)
  })
  const diluentPresets = computed<readonly number[]>(() =>
    state.route === 'nasal'
      ? (peptide.value?.nasalDiluentMl?.values ?? [5, 10, 15])
      : (peptide.value?.diluentMl.values ?? [1, 2, 3, 5]),
  )
  const doseComponent = computed<BlendComponent | null>(() =>
    isBlend.value && state.doseBy !== null ? (state.components[state.doseBy] ?? null) : null,
  )
  const dosePresetSource = computed(() =>
    doseComponent.value
      ? (findPeptide(doseComponent.value.peptideId)?.doses ?? null)
      : (peptide.value?.doses ?? null),
  )
  const solutionColor = computed<SolutionColor>(() =>
    solutionColorFor(peptide.value, state.components),
  )
  const doseUnits = computed(() => doseUnitsFor(state.vialUnit))
  const syringe = computed(() => findSyringe(state.syringeId))
  const sprayer = computed(() => findSprayer(state.sprayerId))

  /** Switches administration route and aligns liquid presets when moving to or from nasal. */
  function setRoute(next: AdministrationRoute) {
    if (state.lockedVialId !== null) return
    const prev = state.route
    if (prev === next) return
    state.route = next
    const crossingNasal = prev === 'nasal' || next === 'nasal'
    if (!crossingNasal) return
    const presets = diluentPresets.value
    if (state.diluentMl === null || !presets.includes(state.diluentMl)) {
      if (next === 'nasal') {
        state.diluentMl = state.vialAmount === 10 && presets.includes(10) ? 10 : (presets[0] ?? 10)
      } else {
        state.diluentMl = presets.includes(3) ? 3 : (presets[0] ?? 3)
      }
    }
  }

  /**
   * The user switched between mg and mcg: convert the number so the dose itself never changes
   * by 1000x. Programmatic unit changes (switching peptide) set value and unit together instead.
   */
  function setDoseUnit(to: AmountUnit) {
    const from = state.doseUnit
    if (state.doseValue !== null && from !== to && areCompatible(from, to)) {
      state.doseValue = roundTo(convert({ value: state.doseValue, unit: from }, to).value, 6)
    }
    state.doseUnit = to
  }

  /**
   * Switch whether a blend dose is entered as the whole blend (`null`) or as one component's
   * amount (index into `state.components`), converting any current dose so the draw stays steady.
   */
  function setDoseBy(next: number | null) {
    if (!isBlend.value || state.doseBy === next) return
    if (next !== null && (next < 0 || next >= state.components.length)) return
    const currentTotal = dose.value
    state.doseBy = next
    if (next === null) {
      const targetUnit: MassUnit = peptide.value?.defaultDoseUnit === 'mcg' ? 'mcg' : 'mg'
      state.doseUnit = targetUnit
      state.doseValue =
        currentTotal && areCompatible(currentTotal.unit, targetUnit)
          ? roundTo(convert(currentTotal, targetUnit).value, 4)
          : null
      return
    }
    const comp = state.components[next]!
    const compPeptide = findPeptide(comp.peptideId)
    const preferred = compPeptide?.doses?.unit ?? compPeptide?.defaultDoseUnit
    const targetUnit: MassUnit =
      preferred === 'mg' || preferred === 'mcg'
        ? preferred
        : state.doseUnit === 'mcg'
          ? 'mcg'
          : 'mg'
    state.doseUnit = targetUnit
    if (currentTotal && comp.amountMg > 0) {
      const share = splitBlendDose(currentTotal, state.components, targetUnit)[next]
      state.doseValue = share ? roundTo(share.dose.value, 4) : null
    } else {
      state.doseValue = null
    }
  }

  function selectPeptide(id: string) {
    if (state.lockedVialId !== null) return
    state.peptideId = id
    Object.assign(state, defaultsFor(findPeptide(id)))
    if (id === CUSTOM_PEPTIDE) {
      state.vialAmount = null
      state.doseValue = null
      state.doseBy = null
    }
  }

  function selectCustom(choice: CustomPeptideChoice) {
    if (state.lockedVialId !== null) return
    state.peptideId = CUSTOM_PEPTIDE
    state.customName = choice.name.trim()
    state.route = 'subq'
    state.components = []
    state.vialUnit = choice.vialUnit
    state.vialAmount = choice.vialAmount
    state.diluentMl = state.diluentMl ?? 3
    state.doseBy = null
    state.doseUnit = choice.vialUnit === 'iu' ? 'iu' : 'mg'
    state.doseValue = null
  }

  function selectCustomBlend(choice: CustomBlendChoice) {
    if (state.lockedVialId !== null) return
    const components = choice.components.map((c) => ({
      name: c.name.trim(),
      amountMg: c.amountMg,
      peptideId: c.peptideId,
    }))
    state.peptideId = CUSTOM_PEPTIDE
    state.customName = choice.name.trim()
    state.route = 'subq'
    state.vialUnit = 'mg'
    state.components = components
    state.vialAmount = blendTotalMg(components)
    state.diluentMl = solutionColorFor(undefined, components) === 'blue' ? 5 : 3
    Object.assign(state, defaultBlendDose(components, 'mg'))
  }

  /** Loads an existing shelf vial and locks peptide, route, contents, and diluent. */
  function loadVial(spec: LoadedVialInput) {
    state.lockedVialId = null
    const targetPeptideId = spec.peptideId ?? CUSTOM_PEPTIDE
    state.peptideId = targetPeptideId
    Object.assign(state, defaultsFor(findPeptide(targetPeptideId)))
    state.customName = spec.peptideId ? '' : spec.name
    state.route = spec.route
    state.vialAmount = spec.amount
    state.vialUnit = spec.unit
    state.diluentMl = spec.diluentMl
    state.components = spec.components?.map((c) => ({ ...c })) ?? []

    if (spec.dose && areCompatible(spec.dose.unit, spec.unit)) {
      state.doseBy = null
      state.doseValue = spec.dose.value
      state.doseUnit = spec.dose.unit
    } else if (state.components.length > 1) {
      Object.assign(state, defaultBlendDose(state.components, spec.unit))
    } else if (!spec.peptideId) {
      state.doseBy = null
      state.doseValue = null
      state.doseUnit = doseUnitsFor(spec.unit)[0]!
    }

    if (spec.route === 'nasal') {
      if (isSprayerId(spec.deviceId)) state.sprayerId = spec.deviceId!
    } else if (spec.deviceId && syringeCatalog.syringes.some((s) => s.id === spec.deviceId)) {
      state.syringeId = spec.deviceId
    }

    state.lockedVialId = spec.id
  }

  function unlockVial() {
    state.lockedVialId = null
    state.remainingSupply = null
  }

  function setRemainingSupply(supply: RemainingSupply | null) {
    state.remainingSupply = supply
  }

  function clearDose() {
    state.doseValue = null
  }

  function setCustomName(name: string) {
    if (state.lockedVialId !== null) return
    state.customName = name
  }

  function setVialAmount(amount: number | null) {
    if (state.lockedVialId !== null) return
    state.vialAmount = amount
  }

  function setVialUnit(unit: AmountUnit) {
    if (state.lockedVialId !== null) return
    state.vialUnit = unit
  }

  function setDiluentMl(ml: number | null) {
    if (state.lockedVialId !== null) return
    state.diluentMl = ml
  }

  function setComponentAmount(index: number, amountMg: number) {
    if (state.lockedVialId !== null) return
    const comp = state.components[index]
    if (!comp) return
    comp.amountMg = amountMg
  }

  function setDoseValue(value: number | null) {
    state.doseValue = value
  }

  function setSyringeId(id: string) {
    state.syringeId = id
  }

  function setSprayerId(id: string) {
    state.sprayerId = id
  }

  // A blend's vial amount is the sum of its components, so editing composition updates it.
  watch(
    () => state.components.map((c) => c.amountMg),
    () => {
      if (state.lockedVialId === null && state.components.length > 1) {
        state.vialAmount = blendTotalMg(state.components)
      }
      if (state.doseBy !== null && state.doseBy >= state.components.length) state.doseBy = null
    },
  )

  // Keep the dose unit valid when the vial unit changes between mass and IU.
  watch(
    () => state.vialUnit,
    () => {
      if (!doseUnits.value.includes(state.doseUnit)) state.doseUnit = doseUnits.value[0]!
    },
  )

  const vial = computed<Quantity | null>(() =>
    state.vialAmount ? { value: state.vialAmount, unit: state.vialUnit } : null,
  )
  const concentration = computed<Concentration | null>(() => {
    if (!vial.value || !state.diluentMl || state.diluentMl <= 0) return null
    try {
      return concentrationOf(vial.value, state.diluentMl)
    } catch (e) {
      if (e instanceof InvalidInputError) return null
      throw e
    }
  })
  const dose = computed<Quantity | null>(() => {
    if (!state.doseValue) return null
    if (doseComponent.value && state.vialUnit !== 'iu') {
      return blendDoseFromComponent(
        { value: state.doseValue, unit: state.doseUnit },
        doseComponent.value.amountMg,
        state.components,
        'mg',
      )
    }
    return { value: state.doseValue, unit: state.doseUnit }
  })

  const missingInputs = computed<readonly ('vial' | 'water' | 'dose')[]>(() => {
    const missing: ('vial' | 'water' | 'dose')[] = []
    if (!vial.value) missing.push('vial')
    if (!state.diluentMl) missing.push('water')
    if (!dose.value) missing.push('dose')
    return missing
  })

  const result = computed<{ plan: DrawPlan } | { error: string } | null>(() => {
    if (!vial.value || !state.diluentMl || !dose.value) return null
    try {
      return { plan: planDraw(vial.value, state.diluentMl, dose.value) }
    } catch (e) {
      if (e instanceof InvalidInputError || e instanceof IncompatibleUnitsError) {
        return { error: e.message }
      }
      throw e
    }
  })

  const plan = computed(() => (result.value && 'plan' in result.value ? result.value.plan : null))
  const error = computed(() =>
    result.value && 'error' in result.value ? result.value.error : null,
  )

  const reading = computed<SyringeReading | null>(() =>
    plan.value ? readSyringe(plan.value.volumeMl, syringe.value) : null,
  )

  const allReadings = computed<SyringeReading[]>(() =>
    plan.value ? syringeCatalog.syringes.map((s) => readSyringe(plan.value!.volumeMl, s)) : [],
  )

  const nasalReading = computed<NasalReading | null>(() => {
    if (state.route !== 'nasal' || !plan.value || !state.diluentMl || !dose.value) return null
    return readNasalSpray(
      plan.value.volumeMl,
      plan.value.concentration,
      state.diluentMl,
      dose.value.unit,
      sprayer.value,
    )
  })

  const allNasalReadings = computed<NasalReading[]>(() => {
    if (state.route !== 'nasal' || !plan.value || !state.diluentMl || !dose.value) return []
    return NASAL_SPRAYERS.map((s) =>
      readNasalSpray(
        plan.value!.volumeMl,
        plan.value!.concentration,
        state.diluentMl!,
        dose.value!.unit,
        s,
      ),
    )
  })

  /**
   * A finer syringe of the same scale (U-100, U-40, mL) when one measures this draw better, or
   * the smallest fitting syringe across scales when the draw exceeds the current syringe's
   * capacity (for example a 2 mL IM draw on a 1 mL syringe).
   */
  const betterSyringe = computed(() => {
    if (!plan.value || state.route === 'nasal') return null
    const family = syringeCatalog.syringes.filter((s) => s.unitsPerMl === syringe.value.unitsPerMl)
    const best = suggestSyringe(plan.value.volumeMl, family)
    if (best && best.tickMl < syringe.value.tickMl) return best
    if (!reading.value?.fits) {
      return suggestSyringe(plan.value.volumeMl, syringeCatalog.syringes)
    }
    return null
  })

  /**
   * Set the dose from a draw read off the syringe: the reverse calculator. A blend dosed by one
   * ingredient gets that ingredient's share of the drawn amount.
   */
  function setDrawMl(ml: number) {
    const p = plan.value
    if (!p || !(ml > 0)) return
    const comp = doseComponent.value
    const total = blendTotalMg(state.components)
    const share = comp && state.vialUnit !== 'iu' && total > 0 ? comp.amountMg / total : 1
    if (!(share > 0)) return
    state.doseValue = doseForVolume(ml, p.concentration, state.doseUnit, share)
  }

  const componentDoses = computed(() =>
    isBlend.value && dose.value && state.vialUnit !== 'iu'
      ? splitBlendDose(dose.value, state.components, 'mcg')
      : [],
  )

  /**
   * The strongest capped ingredient decides whether this mix may sting. When it does, say how
   * to dilute the dose in the syringe, which works without remixing the vial.
   */
  function comfortWarning(drawMl: number, syringe: SyringeSpec): CalculatorWarning | null {
    const caps = comfortCaps(injectionSiteConcerns(peptide.value, state.components, vial.value))
    const gentleMinMl = gentleWaterMl(caps)
    const waterMl = state.diluentMl
    if (gentleMinMl === null || !waterMl || waterMl >= gentleMinMl - 1e-9) return null
    const cap = caps.find((c) => c.amountMg / c.maxMgPerMl >= gentleMinMl - 1e-9)!
    const topUp = syringeTopUp(drawMl, waterMl, gentleMinMl, syringe)
    const remedy = topUp
      ? `To reduce stinging, draw the dose, then pull bacteriostatic water into the same syringe up to ${scaleLabel(topUp)}.`
      : 'More water may sting less.'
    return {
      tone: 'notice',
      text: `${cap.name} at ${roundTo(cap.amountMg / waterMl, 1)} mg/mL is stronger than ${cap.maxMgPerMl} mg/mL, above which users report stinging. ${remedy}`,
    }
  }

  function remainingSupplyWarning(volumeMl: number): CalculatorWarning | null {
    const rem = state.remainingSupply
    if (!rem || !dose.value || !areCompatible(dose.value.unit, rem.unit)) return null
    if (volumeMl > (state.diluentMl ?? 0) + 1e-9) return null
    const needed = convert(dose.value, rem.unit).value
    if (needed <= rem.amount + 1e-9) return null
    return {
      tone: 'alert',
      text: `This dose exceeds the ${formatQuantity({ value: roundTo(rem.amount, 3), unit: rem.unit })} left in this vial.`,
    }
  }

  const warnings = computed<CalculatorWarning[]>(() => {
    const list: CalculatorWarning[] = []
    const p = plan.value
    if (!p) return list
    if (state.route === 'nasal') {
      const nr = nasalReading.value
      if (!nr) return list
      if (p.volumeMl > (state.diluentMl ?? 0) + 1e-9) {
        list.push({ tone: 'alert', text: 'This dose is more than the bottle contains.' })
      } else {
        const remWarn = remainingSupplyWarning(p.volumeMl)
        if (remWarn) list.push(remWarn)
      }
      if (p.volumeMl <= (state.diluentMl ?? 0) + 1e-9) {
        if (nr.belowOneSpray) {
          list.push({
            tone: 'alert',
            text: 'Less than 1 full spray. Add more liquid or choose a smaller-volume pump.',
          })
        } else if (!nr.isWholeSprays) {
          const low = Math.floor(nr.sprays)
          const high = Math.ceil(nr.sprays)
          const lowDose = formatQuantity({
            value: roundTo(nr.dosePerSpray.value * low, 4),
            unit: nr.dosePerSpray.unit,
          })
          const highDose = formatQuantity({
            value: roundTo(nr.dosePerSpray.value * high, 4),
            unit: nr.dosePerSpray.unit,
          })
          list.push({
            tone: 'notice',
            text: `Spray pumps deliver whole sprays: ${sprayLabel(low)} = ${lowDose}, ${sprayLabel(high)} = ${highDose}. Adjust liquid or dose for whole sprays.`,
          })
        }
      }
      if (!nr.belowOneSpray && nr.volumeMl > 0.5 + 1e-9) {
        list.push({
          tone: 'notice',
          text: 'More than 0.5 mL in one nasal dose may run off rather than absorb. Less liquid gives fewer sprays per dose.',
        })
      }
      return list
    }

    const r = reading.value
    if (!r) return list
    if (p.volumeMl > (state.diluentMl ?? 0) + 1e-9) {
      list.push({ tone: 'alert', text: 'This dose is more than the vial contains.' })
    } else {
      const remWarn = remainingSupplyWarning(p.volumeMl)
      if (remWarn) list.push(remWarn)
    }
    if (!r.fits) {
      list.push({
        tone: 'alert',
        text: `Needs ${r.fillsNeeded} full draws of this syringe. Use a larger syringe or less water.`,
      })
    } else if (r.belowResolution) {
      list.push({
        tone: 'alert',
        text: 'Too small to measure on this syringe. Use a finer syringe or more water.',
      })
    }
    if (isInjectableRoute(state.route)) {
      const comfort = comfortWarning(p.volumeMl, r.syringe)
      if (comfort) list.push(comfort)
    }
    if (r.syringe.unitsPerMl === 40) {
      list.push({
        tone: 'notice',
        text: 'U-40 units differ from U-100 units. Check the syringe label.',
      })
    }
    return list
  })

  return {
    state,
    isLocked,
    peptide,
    isBlend,
    availableRoutes,
    diluentPresets,
    doseComponent,
    dosePresetSource,
    solutionColor,
    doseUnits,
    syringe,
    sprayer,
    vial,
    concentration,
    dose,
    missingInputs,
    plan,
    error,
    reading,
    allReadings,
    nasalReading,
    allNasalReadings,
    betterSyringe,
    componentDoses,
    warnings,
    actions: {
      selectPeptide,
      selectCustom,
      selectCustomBlend,
      loadVial,
      unlockVial,
      setRemainingSupply,
      clearDose,
      setCustomName,
      setVialAmount,
      setVialUnit,
      setDiluentMl,
      setComponentAmount,
      setDoseValue,
      setSyringeId,
      setSprayerId,
      setRoute,
      setDoseBy,
      setDoseUnit,
      setDrawMl,
    },
  }
}
