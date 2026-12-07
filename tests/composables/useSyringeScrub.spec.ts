import { describe, expect, it } from 'vitest'
import { stepAt, stepForKey, type ScrubScale } from '@/composables/useSyringeScrub'

const scale: ScrubScale = { emptyX: 100, fullX: 600, steps: 50, bigStep: 5 }

describe('stepAt', () => {
  it('snaps a drawing x to the nearest step', () => {
    expect(stepAt(350, scale)).toBe(25)
    expect(stepAt(354, scale)).toBe(25)
    expect(stepAt(356, scale)).toBe(26)
  })

  it('never empties the syringe and never passes full', () => {
    expect(stepAt(0, scale)).toBe(1)
    expect(stepAt(100, scale)).toBe(1)
    expect(stepAt(900, scale)).toBe(50)
  })
})

describe('stepForKey', () => {
  it('moves one step on arrows and one numbered mark on page keys', () => {
    expect(stepForKey('ArrowRight', 0.5, scale)).toBe(26)
    expect(stepForKey('ArrowDown', 0.5, scale)).toBe(24)
    expect(stepForKey('PageUp', 0.5, scale)).toBe(30)
    expect(stepForKey('PageDown', 0.5, scale)).toBe(20)
    expect(stepForKey('Home', 0.5, scale)).toBe(1)
    expect(stepForKey('End', 0.5, scale)).toBe(50)
  })

  it('stays between one step and full, even from over capacity', () => {
    expect(stepForKey('ArrowLeft', 0.02, scale)).toBe(1)
    expect(stepForKey('ArrowRight', 1, scale)).toBe(50)
    expect(stepForKey('ArrowLeft', 1.4, scale)).toBe(49)
  })

  it('ignores other keys', () => {
    expect(stepForKey('a', 0.5, scale)).toBeNull()
  })
})
