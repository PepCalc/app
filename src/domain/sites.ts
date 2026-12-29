import type { AdministrationRoute } from './routes'

/** Supported injection sites across PepCalc (Gliplog's sites plus glutes left and right). */
export const INJECTION_SITES = [
  'abdomen-left',
  'abdomen-right',
  'thigh-left',
  'thigh-right',
  'arm-left',
  'arm-right',
  'glute-left',
  'glute-right',
] as const

export type InjectionSite = (typeof INJECTION_SITES)[number]

/** Intramuscular sites exclude the abdomen: muscle injections use glute, thigh or upper arm. */
const IM_SITES: readonly InjectionSite[] = [
  'glute-left',
  'glute-right',
  'thigh-left',
  'thigh-right',
  'arm-left',
  'arm-right',
]

const SITE_MODES = ['rotate', 'fixed'] as const
export type SiteMode = (typeof SITE_MODES)[number]

/** Plain words for each injection site, shared by protocols, draws and the history list. */
export const SITE_LABELS: Record<InjectionSite, string> = {
  'abdomen-left': 'Belly, left',
  'abdomen-right': 'Belly, right',
  'thigh-left': 'Thigh, left',
  'thigh-right': 'Thigh, right',
  'arm-left': 'Arm, left',
  'arm-right': 'Arm, right',
  'glute-left': 'Glute, left',
  'glute-right': 'Glute, right',
}

/** Anatomical sites valid for a route: all 8 for SubQ, muscle sites for IM, none for nasal. */
export function sitesForRoute(route: AdministrationRoute = 'subq'): readonly InjectionSite[] {
  if (route === 'nasal') return []
  if (route === 'im') return IM_SITES
  return INJECTION_SITES
}

export function isValidInjectionSite(value: unknown): value is InjectionSite {
  return typeof value === 'string' && INJECTION_SITES.includes(value as InjectionSite)
}

export function isValidSiteForRoute(
  value: unknown,
  route: AdministrationRoute = 'subq',
): value is InjectionSite {
  return typeof value === 'string' && sitesForRoute(route).includes(value as InjectionSite)
}

export function isValidSiteMode(value: unknown): value is SiteMode {
  return typeof value === 'string' && SITE_MODES.includes(value as SiteMode)
}

/** The site that follows `lastSite` in rotation order for `route`, wrapping around at the end. */
export function nextRotationSite(lastSite: InjectionSite): InjectionSite
export function nextRotationSite(
  lastSite: InjectionSite,
  route: AdministrationRoute,
): InjectionSite | null
export function nextRotationSite(
  lastSite: InjectionSite,
  route: AdministrationRoute = 'subq',
): InjectionSite | null {
  const sites = sitesForRoute(route)
  if (sites.length === 0) return null
  const index = sites.indexOf(lastSite)
  if (index === -1) return sites[0]!
  return sites[(index + 1) % sites.length]!
}

export interface SiteSuggestion {
  /** Site to pre-select on a new draw, or null when the protocol has no site preference. */
  prefill: InjectionSite | null
  /** Next site in rotation to show as a hint, or null when fixed or no site history exists. */
  nextInRotation: InjectionSite | null
}

/**
 * Picks the suggested injection site for a new draw from the peptide's protocol setting and the
 * last logged draw site, filtered to sites valid for `route`. Nasal doses never suggest a site;
 * IM rotation cycles only through muscle sites.
 */
export function suggestedSiteFor(
  protocol: { site: InjectionSite | null; siteMode: SiteMode | null } | undefined,
  lastDrawSite: InjectionSite | null,
  route: AdministrationRoute = 'subq',
): SiteSuggestion {
  if (route === 'nasal') return { prefill: null, nextInRotation: null }
  const protocolSite =
    protocol?.site && isValidSiteForRoute(protocol.site, route) ? protocol.site : null
  const validLast = lastDrawSite && isValidSiteForRoute(lastDrawSite, route) ? lastDrawSite : null
  if (protocolSite) {
    if (protocol?.siteMode === 'fixed') {
      return { prefill: protocolSite, nextInRotation: null }
    }
    const next = validLast ? nextRotationSite(validLast, route) : protocolSite
    return { prefill: next, nextInRotation: next }
  }
  return {
    prefill: null,
    nextInRotation: validLast ? nextRotationSite(validLast, route) : null,
  }
}
