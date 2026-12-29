/** Supported ways a peptide or solution can be administered. */
const ADMINISTRATION_ROUTES = ['subq', 'im', 'nasal'] as const

export type AdministrationRoute = (typeof ADMINISTRATION_ROUTES)[number]

/** Short display names for each route, shared by the calculator, dialogs and timeline. */
export const ROUTE_LABELS: Record<AdministrationRoute, string> = {
  subq: 'SubQ',
  im: 'IM',
  nasal: 'Nasal',
}

export function isValidRoute(value: unknown): value is AdministrationRoute {
  return typeof value === 'string' && ADMINISTRATION_ROUTES.includes(value as AdministrationRoute)
}

/** True for routes that inject liquid with a syringe and track anatomical injection sites. */
export function isInjectableRoute(route: AdministrationRoute): boolean {
  return route === 'subq' || route === 'im'
}

/**
 * Routes a peptide supports: its catalog list (defaulting to SubQ when omitted), or every route
 * for a custom peptide so users can track SubQ, IM or nasal preparations.
 */
export function routesForPeptide(
  peptide: { routes?: readonly AdministrationRoute[] } | undefined,
): readonly AdministrationRoute[] {
  if (!peptide) return ADMINISTRATION_ROUTES
  return peptide.routes?.length ? peptide.routes : ['subq']
}

/** Starting route for a peptide: its first listed route, or SubQ. */
export function defaultRouteFor(
  peptide: { routes?: readonly AdministrationRoute[] } | undefined,
): AdministrationRoute {
  return routesForPeptide(peptide)[0] ?? 'subq'
}
