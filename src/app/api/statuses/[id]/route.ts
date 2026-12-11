import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { viewerKey, viewerHashToKey } from '@/lib/feature-store'
import {
  getStatusItem,
  recordStatusView,
  statusViewRateOk,
  statusViewCount,
  statusViewers,
  resolveViewers,
  hasSeenStatus,
} from '@/lib/status-store'

/**
 * View / view-tracking for one status.
 *
 * GET  → the full status item + resolved author (for the viewer's next/prev
 *        chains) ONLY while it is active (not expired, not hidden) and only
 *        when the caller satisfies its visibility rule. Expired statuses
 *        404 — spec §4.6 "stop appearing in the viewer".
 * POST → record a unique view (once per status+viewer). Signed-in viewers
 *        are keyed by their uuid; anonymous visitors by a hashed client id
 *        (privacy-conscious, disclosed in the UI — no personal data).
 *        view=1 returns the owner/admin viewer list.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const { id } = await ctx.params
    if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')

    const user = await getActiveUser()
    const item = await getStatusItem(id)
    if (!item) return errors.notFound('Status')

    const expired = Date.parse(item.expiresAt) <= Date.now()
    if (expired || item.removedAt) return errors.notFound('Status')
    if (item.visibility === 'members' && !user) return errors.unauthorized()

    const isOwner = user?.id === item.userId
    if (isOwner || user?.role === 'admin') {
      const [count, entries] = await Promise.all([statusViewCount(id), statusViewers(id)])
      const viewers = await resolveViewers(entries)
      return ok({ status: item, viewsCount: count, viewers })
    }
    return ok({ status: item, viewsCount: null, viewers: null })
  })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const { id } = await ctx.params
    if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')

    const user = await getActiveUser()
    const item = await getStatusItem(id)
    if (!item) return errors.notFound('Status')
    if (Date.parse(item.expiresAt) <= Date.now() || item.removedAt) return errors.notFound('Status')
    if (item.visibility === 'members' && !user) return errors.unauthorized()

    const rawViewer = viewerKey(user?.id ?? null, req.headers.get('x-mux-visitor'))
    const viewer = viewerHashToKey(rawViewer)
    const identity = user ? `u:${user.id}` : viewer ?? 'anon'
    if (!statusViewRateOk(identity)) return ok({ counted: false, limited: true })

    const counted = await recordStatusView(id, viewer)
    return ok({ counted })
  })
}
