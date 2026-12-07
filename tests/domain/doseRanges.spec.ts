import { describe, expect, it } from 'vitest'
import { rangeKey } from '@/domain/doseBands'
import { rangesInUnit } from '@/domain/doseRanges'

const RETA = [
  { from: 0.5, to: 2.4 },
  { from: 2.5, to: 4.9 },
]

describe('rangesInUnit', () => {
  it('converts mg ranges for draws pooled in mcg, without float noise', () => {
    const ranges = rangesInUnit(RETA, 'mg', 'mcg')
    expect(ranges).toEqual([
      { from: 500, to: 2400 },
      { from: 2500, to: 4900 },
    ])
    expect(rangeKey(ranges!, 'mcg').map((r) => r.text)).toEqual([
      'Up to 2400 mcg',
      '2500 mcg and up',
    ])
  })

  it('converts mcg ranges for draws pooled in mg', () => {
    expect(rangesInUnit([{ from: 250, to: 499 }], 'mcg', 'mg')).toEqual([{ from: 0.25, to: 0.499 }])
  })

  it('keeps ranges in the same unit as they are', () => {
    expect(rangesInUnit(RETA, 'mg', 'mg')).toEqual(RETA)
  })

  it('gives no ranges across IU and mass', () => {
    expect(rangesInUnit(RETA, 'mg', 'iu')).toBeNull()
  })
})
