/**
 * Whether PepCalc may notify, for the reminder screens. The web build has no way to schedule
 * a notification, so it is always "unsupported" there and never loads the native plugins.
 */
export type NotificationAccess = 'granted' | 'denied' | 'prompt' | 'unsupported'

const native = () => import('./nativeReminders')

/** Unsupported if the native plugin fails, so the reminder dialog never spins forever. */
export async function checkNotificationAccess(): Promise<NotificationAccess> {
  if (!__NATIVE__) return 'unsupported'
  try {
    return await (await native()).checkAccess()
  } catch {
    return 'unsupported'
  }
}

/** Asks the system for permission if it still can; resolves with the outcome. */
export async function requestNotificationAccess(): Promise<NotificationAccess> {
  if (!__NATIVE__) return 'unsupported'
  try {
    const { checkAccess, requestAccess } = await native()
    return (await checkAccess()) === 'granted' ? 'granted' : await requestAccess()
  } catch {
    return 'unsupported'
  }
}

/** Opens PepCalc's notification settings on the phone; false if that could not be done. */
export async function openNotificationSettings(): Promise<boolean> {
  if (!__NATIVE__) return false
  try {
    await (await native()).openSettings()
    return true
  } catch {
    return false
  }
}
