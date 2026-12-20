import { ok, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { vapidPublicKey, pushReady, countSubscriptions } from '@/lib/push'

/**
 * Push registration state for the UI (spec §34): VAPID public key (safe to
 * expose — it only identifies the application server), whether subscription
 * storage is reachable, and whether THIS user already has a registered device.
 * A temporary push-store outage must not turn a healthy signed-in session into
 * an authentication/server error screen; the UI can retry this status later.
 */
export async function GET() {
  return guard(async () => {
    const user = await getActiveUser()
    if (!user) return errors.unauthorized()

    let ready = false
    let devices = 0
    try {
      ready = await pushReady()
      if (ready) devices = await countSubscriptions(user.id)
    } catch (error) {
      console.warn('[push] status lookup temporarily unavailable:', error instanceof Error ? error.message : 'unknown error')
      ready = false
      devices = 0
    }

    return ok({
      publicKey: vapidPublicKey(),
      persistenceReady: ready,
      subscribed: devices > 0,
      devices,
    }, { headers: { 'Cache-Control': 'no-store' } })
  })
}
