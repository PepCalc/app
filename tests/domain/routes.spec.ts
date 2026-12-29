import { describe, expect, it } from 'vitest'
import {
  defaultRouteFor,
  isInjectableRoute,
  isValidRoute,
  ROUTE_LABELS,
  routesForPeptide,
} from '@/domain/routes'

describe('routes', () => {
  it('validates supported administration routes', () => {
    expect(isValidRoute('subq')).toBe(true)
    expect(isValidRoute('im')).toBe(true)
    expect(isValidRoute('nasal')).toBe(true)
    expect(isValidRoute('oral')).toBe(false)
    expect(isValidRoute(null)).toBe(false)
  })

  it('distinguishes injectable routes from nasal', () => {
    expect(isInjectableRoute('subq')).toBe(true)
    expect(isInjectableRoute('im')).toBe(true)
    expect(isInjectableRoute('nasal')).toBe(false)
    expect(ROUTE_LABELS).toEqual({ subq: 'SubQ', im: 'IM', nasal: 'Nasal' })
  })

  it('resolves routes and default route for catalog and custom peptides', () => {
    expect(routesForPeptide(undefined)).toEqual(['subq', 'im', 'nasal'])
    expect(defaultRouteFor(undefined)).toBe('subq')
    expect(routesForPeptide({})).toEqual(['subq'])
    expect(routesForPeptide({ routes: ['subq', 'nasal'] })).toEqual(['subq', 'nasal'])
    expect(defaultRouteFor({ routes: ['im', 'subq'] })).toBe('im')
  })
})
