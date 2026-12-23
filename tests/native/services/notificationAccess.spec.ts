import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  checkAccess: vi.fn(),
  requestAccess: vi.fn(),
  openSettings: vi.fn(),
}))
vi.mock('@/services/reminders/nativeReminders', () => native)

const { checkNotificationAccess, requestNotificationAccess } =
  await import('@/services/reminders/notificationAccess')

beforeEach(() => {
  native.checkAccess.mockReset()
  native.requestAccess.mockReset()
  native.openSettings.mockReset()
})

describe('notificationAccess on native', () => {
  it('returns unsupported when checkAccess rejects instead of leaving the UI spinning', async () => {
    native.checkAccess.mockRejectedValue(new TypeError('Cannot read properties of undefined'))
    await expect(checkNotificationAccess()).resolves.toBe('unsupported')
  })

  it('returns unsupported when requestAccess rejects', async () => {
    native.checkAccess.mockResolvedValue('prompt')
    native.requestAccess.mockRejectedValue(new Error('plugin failed'))
    await expect(requestNotificationAccess()).resolves.toBe('unsupported')
  })

  it('returns granted without re-requesting when already allowed', async () => {
    native.checkAccess.mockResolvedValue('granted')
    await expect(requestNotificationAccess()).resolves.toBe('granted')
    expect(native.requestAccess).not.toHaveBeenCalled()
  })
})
