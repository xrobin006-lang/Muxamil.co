import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { countSubscriptions, sendPushToUser } from '@/lib/push'

/** Send a test alert only to the currently authenticated account's own devices. */
export async function POST() {
  return guard(async () => {
    const user = await getActiveUser()
    if (!user) return errors.unauthorized()

    const devices = await countSubscriptions(user.id)
    if (devices === 0) {
      return fail('This account has no registered push device yet. Enable important alerts on this account first.', 409, {
        code: 'PUSH_DEVICE_NOT_REGISTERED',
        devices: 0,
      })
    }

    const result = await sendPushToUser(user.id, {
      title: 'Muxamil.co test notification',
      body: 'Push delivery is connected to this account and device.',
      url: '/?view=notifications',
      tag: `push-test:${user.id}:${Date.now()}`,
    })

    if (!result.ready) {
      return fail('Push service is not ready. Check VAPID configuration and subscription storage.', 503, {
        code: 'PUSH_SERVICE_NOT_READY',
        devices,
      })
    }
    if (result.accepted === 0) {
      return fail('No registered device accepted the test notification. Check the server log for the push provider response.', 502, {
        code: 'PUSH_DELIVERY_FAILED',
        devices: result.devices,
        accepted: 0,
        failed: result.failed,
      })
    }

    return ok({ success: true, devices: result.devices, accepted: result.accepted, failed: result.failed })
  })
}
