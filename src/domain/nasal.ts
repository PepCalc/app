import type { MarkFit } from './diluent'
import {
  concentrationOf,
  drawVolumeMl,
  InvalidInputError,
  type Concentration,
} from './reconstitution'
import { convert, roundTo, type AmountUnit, type Quantity } from './units'

/** Metered nasal spray pump or dropper geometry. */
export interface NasalSprayerSpec {
  id: string
  label: string
  /** Volume dispensed per spray actuation (or drop) in mL. */
  mlPerSpray: number
  /** Equivalent volume in microlitres for clear display. */
  microliters: number
  description: string
}

/** Standard metered nasal spray pump volumes (Aptar VP7 / CPS platforms and standard droppers). */
export const NASAL_SPRAYERS: readonly NasalSprayerSpec[] = [
  {
    id: 'spray-0.1ml',
    label: 'Standard nasal spray, 0.1 mL (100 µL/spray)',
    mlPerSpray: 0.1,
    microliters: 100,
    description: 'Most common metered nasal pump: 10 sprays per mL.',
  },
  {
    id: 'spray-0.05ml',
    label: 'Fine-mist or dropper, 0.05 mL (50 µL)',
    mlPerSpray: 0.05,
    microliters: 50,
    description: 'Half-volume pump or standard nasal drop: 20 per mL.',
  },
  {
    id: 'spray-0.14ml',
    label: 'High-output nasal spray, 0.14 mL (140 µL/spray)',
    mlPerSpray: 0.14,
    microliters: 140,
    description: 'Higher-volume metered pump: about 7 sprays per mL.',
  },
]

export const DEFAULT_SPRAYER_ID = 'spray-0.1ml'

export function isSprayerId(id: string | null | undefined): boolean {
  return typeof id === 'string' && NASAL_SPRAYERS.some((s) => s.id === id)
}

export function findSprayer(id: string | null | undefined): NasalSprayerSpec {
  return NASAL_SPRAYERS.find((s) => s.id === id) ?? NASAL_SPRAYERS[0]!
}

export interface NasalReading {
  sprayer: NasalSprayerSpec
  volumeMl: number
  /** Exact number of sprays needed for the dose (`volumeMl / mlPerSpray`). */
  sprays: number
  /** Nearest whole spray count (at least 1). */
  nearestWholeSprays: number
  /** Relative error of rounding to `nearestWholeSprays`. */
  sprayRoundingError: number
  /** True when `sprays` is at least 1 and within 0.5% of an integer spray count. */
  isWholeSprays: boolean
  /** True when the dose requires less than one full spray. */
  belowOneSpray: boolean
  /** Amount of peptide delivered by 1 spray, in the requested dose unit. */
  dosePerSpray: Quantity
  /** Whole sprays held by the full bottle (`diluentMl / mlPerSpray`), before priming. */
  spraysPerBottle: number
}

const WHOLE_SPRAY_TOLERANCE = 0.005
const NEAR_SPRAY_TOLERANCE = 0.05

/** Computes how a dose translates to metered sprays on `sprayer`. */
export function readNasalSpray(
  volumeMl: number,
  concentration: Concentration,
  diluentMl: number,
  doseUnit: AmountUnit,
  sprayer: NasalSprayerSpec,
): NasalReading {
  const sprays = volumeMl / sprayer.mlPerSpray
  const nearestWholeSprays = Math.max(1, Math.round(sprays + 1e-9))
  const sprayRoundingError = sprays > 0 ? Math.abs(nearestWholeSprays - sprays) / sprays : 0
  const belowOneSpray = sprays < 1 - 1e-3
  const perSprayInVialUnit: Quantity = {
    value: sprayer.mlPerSpray * concentration.perMl,
    unit: concentration.unit,
  }
  const perSprayValue = roundTo(convert(perSprayInVialUnit, doseUnit).value, 4)
  return {
    sprayer,
    volumeMl,
    sprays,
    nearestWholeSprays,
    sprayRoundingError,
    isWholeSprays: !belowOneSpray && sprayRoundingError <= WHOLE_SPRAY_TOLERANCE,
    belowOneSpray,
    dosePerSpray: { value: perSprayValue, unit: doseUnit },
    spraysPerBottle: Math.floor(diluentMl / sprayer.mlPerSpray + 1e-9),
  }
}

/** "1 spray", "2 sprays", or "2.5 sprays". */
export function sprayLabel(sprays: number): string {
  const rounded = roundTo(sprays, 2)
  return `${rounded} ${rounded === 1 ? 'spray' : 'sprays'}`
}

const WATER_STEP_ML = 0.5
const MAX_BOTTLE_ML = 30
/** Above 4 sprays (2 per nostril), nasal liquid increasingly runs down the throat. */
const COMFORTABLE_MAX_SPRAYS = 4
const MAX_WORKABLE_SPRAYS = 12

export interface NasalDiluentRequest {
  vial: Quantity
  lowDose: Quantity
  highDose: Quantity
  sprayer: NasalSprayerSpec
  bottleCapacityMl: number
}

export interface NasalDiluentOption {
  waterMl: number
  concentration: Concentration
  low: NasalReading
  high: NasalReading
  fitsBottle: boolean
  /** Exact whole sprays (`on`), near whole (`near`), or fractional (`between`). */
  sprayFit: MarkFit
  /** True when the largest planned dose needs at most 4 sprays (2 per nostril). */
  comfortable: boolean
}

export type NasalDiluentProblem = 'too-large' | 'too-small' | 'range-too-wide' | 'more-than-vial'

export interface NasalDiluentAdvice {
  ranked: NasalDiluentOption[]
  problem: NasalDiluentProblem | null
}

const FIT_RANK: Record<MarkFit, number> = { on: 0, near: 1, between: 2 }

function sprayFitFor(readings: readonly NasalReading[]): MarkFit {
  const worst = Math.max(...readings.map((r) => r.sprayRoundingError))
  if (worst <= WHOLE_SPRAY_TOLERANCE) return 'on'
  return worst <= NEAR_SPRAY_TOLERANCE ? 'near' : 'between'
}

function candidateBottleVolumes(): number[] {
  const steps = Math.round(MAX_BOTTLE_ML / WATER_STEP_ML)
  return Array.from({ length: steps }, (_, i) => (i + 1) * WATER_STEP_ML)
}

function optionFor(waterMl: number, req: NasalDiluentRequest): NasalDiluentOption {
  const concentration = concentrationOf(req.vial, waterMl)
  const low = readNasalSpray(
    drawVolumeMl(req.lowDose, concentration),
    concentration,
    waterMl,
    req.lowDose.unit,
    req.sprayer,
  )
  const high = readNasalSpray(
    drawVolumeMl(req.highDose, concentration),
    concentration,
    waterMl,
    req.highDose.unit,
    req.sprayer,
  )
  return {
    waterMl,
    concentration,
    low,
    high,
    fitsBottle: waterMl <= req.bottleCapacityMl + 1e-9,
    sprayFit: sprayFitFor([low, high]),
    comfortable: high.sprays <= COMFORTABLE_MAX_SPRAYS + 1e-3,
  }
}

/*
 * Ranking, most important first: fit inside the spray bottle; land doses on whole sprays; keep
 * each dose to at most 4 sprays (2 per nostril) to avoid throat runoff; then prefer more liquid
 * within that band so doses split cleanly across both nostrils (e.g. 2 sprays of 100 mcg).
 */
function compareNasalOptions(a: NasalDiluentOption, b: NasalDiluentOption): number {
  const byFlag = (x: boolean, y: boolean) => Number(y) - Number(x)
  return (
    byFlag(a.fitsBottle, b.fitsBottle) ||
    FIT_RANK[a.sprayFit] - FIT_RANK[b.sprayFit] ||
    byFlag(a.comfortable, b.comfortable) ||
    (a.comfortable ? b.waterMl - a.waterMl : a.waterMl - b.waterMl)
  )
}

/**
 * Ranks liquid volumes for a nasal spray bottle so planned doses land on whole sprays and stay
 * within practical nasal retention volume.
 */
export function adviseNasalDiluent(req: NasalDiluentRequest): NasalDiluentAdvice {
  if (!(req.bottleCapacityMl > 0)) throw new InvalidInputError('Bottle capacity must be positive.')
  const fail = (problem: NasalDiluentProblem): NasalDiluentAdvice => ({ ranked: [], problem })

  const highInVialUnit = convert(req.highDose, req.vial.unit).value
  if (highInVialUnit > req.vial.value + 1e-9) return fail('more-than-vial')

  const all = candidateBottleVolumes().map((ml) => optionFor(ml, req))
  const workable = all.filter(
    (o) =>
      !o.low.belowOneSpray &&
      o.high.volumeMl <= o.waterMl + 1e-9 &&
      o.high.sprays <= MAX_WORKABLE_SPRAYS + 1e-9,
  )
  if (workable.length === 0) {
    if (!all.some((o) => o.high.sprays <= MAX_WORKABLE_SPRAYS + 1e-9)) return fail('too-large')
    if (all.every((o) => o.low.belowOneSpray)) return fail('too-small')
    return fail('range-too-wide')
  }
  return { ranked: workable.sort(compareNasalOptions), problem: null }
}

/** Short comparable list of nasal bottle volumes, sorted in ascending liquid volume. */
export function shortlistNasal(advice: NasalDiluentAdvice, size = 4): NasalDiluentOption[] {
  const inBottle = advice.ranked.filter((o) => o.fitsBottle)
  const picked = (inBottle.length ? inBottle : advice.ranked).slice(0, size)
  return picked.sort((a, b) => a.waterMl - b.waterMl)
}
