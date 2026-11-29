import { describe, expect, it } from 'vitest'
import { shouldDismissSheet } from '@/composables/useSheetSwipe'

describe('shouldDismissSheet', () => {
  it('returns false when there is no downward offset', () => {
    expect(shouldDismissSheet({ offsetY: 0, velocityY: 1, sheetHeight: 360 })).toBe(false)
    expect(shouldDismissSheet({ offsetY: -12, velocityY: 1, sheetHeight: 360 })).toBe(false)
  })

  it('dismisses past 25% of the sheet height and snaps back before it', () => {
    expect(shouldDismissSheet({ offsetY: 89, velocityY: 0.1, sheetHeight: 360 })).toBe(false)
    expect(shouldDismissSheet({ offsetY: 90, velocityY: 0.1, sheetHeight: 360 })).toBe(true)
  })

  it('clamps the distance threshold between 56 px and 112 px', () => {
    expect(shouldDismissSheet({ offsetY: 55, velocityY: 0, sheetHeight: 120 })).toBe(false)
    expect(shouldDismissSheet({ offsetY: 56, velocityY: 0, sheetHeight: 120 })).toBe(true)
    expect(shouldDismissSheet({ offsetY: 111, velocityY: 0, sheetHeight: 800 })).toBe(false)
    expect(shouldDismissSheet({ offsetY: 112, velocityY: 0, sheetHeight: 800 })).toBe(true)
    expect(shouldDismissSheet({ offsetY: 71, velocityY: 0, sheetHeight: 0 })).toBe(false)
    expect(shouldDismissSheet({ offsetY: 72, velocityY: 0, sheetHeight: 0 })).toBe(true)
  })

  it('dismisses on a quick downward flick past the minimum travel', () => {
    expect(shouldDismissSheet({ offsetY: 27, velocityY: 0.6, sheetHeight: 400 })).toBe(false)
    expect(shouldDismissSheet({ offsetY: 28, velocityY: 0.45, sheetHeight: 400 })).toBe(true)
  })

  it('cancels dismissal when flicked upward before lifting', () => {
    expect(shouldDismissSheet({ offsetY: 150, velocityY: -0.31, sheetHeight: 360 })).toBe(false)
  })
})
