import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { viewerHashToKey } from '@/lib/feature-store'
import { viewerKey as makeViewerKey } from '@/lib/feature-store'
import {
  saveProgress, resetProgress, getProgress, listProgressForUser,
  recordWatchEvent,
} from '@/lib/learning/learning-store'
import { activeSourceOf } from '@/lib/wf-store'
import { getWfVideo } from '@/lib/wf-store'

/**
 * Learning progress API (spec §11 Continue Watching).
 *
 * POST   /api/learning/progress   { videoSlug, positionSeconds, durationSeconds }
 *   Periodic + pause + visibility-change saves. Throttled server-side against
 *   meaningless writes (see learning-store.saveProgress).
 * PUT    /api/learning/progress   { videoSlug, action: 'reset' }
 *   Start Again.
 * GET    /api/learning/progress[?videoSlug=…]
 *   One row or all rows (cross-device resume + stats).
 *
 * Anonymous visitors get nothing (no cross-device claims for them) — but
 * their 'start' analytics event still records through the viewer key.
 */

function viewerKeyOf(user: { id: string } | null, req: NextRequest): string | null {
  if (user) return makeViewerKey(user.id, null)
  return viewerHashToKey(makeViewerKey(null, req.headers.get('x-mux-visitor')))
}

export async function GET(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser().catch(() => null)
    if (!user) return errors.unauthorized()
    const slug = req.nextUrl.searchParams.get('videoSlug')
    if (slug) return ok({ progress: await getProgress(user.id, slug) })
    return ok({ progress: await listProgressForUser(user.id) })
  })
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser().catch(() => null)
    if (!user) return errors.unauthorized()

    const body = (await req.json().catch(() => null)) as {
      videoSlug?: string
      positionSeconds?: number
      durationSeconds?: number
      event?: 'start' | 'heartbeat' | 'complete' | 'resume'
      playbackSource?: string
    } | null
    const slug = String(body?.videoSlug ?? '')
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) return fail('Invalid video slug.')

    const video = await getWfVideo(slug)
    if (!video || video.status !== 'published') return errors.notFound('Video')

    const pos = Number(body?.positionSeconds)
    const dur = Number(body?.durationSeconds)
    const positionSeconds = Number.isFinite(pos) && pos >= 0 ? pos : 0
    const durationSeconds = Number.isFinite(dur) && dur >= 0 ? dur : 0

    const row = await saveProgress(user.id, slug, positionSeconds, durationSeconds)

    // Analytics event rides along (same request; no extra round trip).
    const viewer = viewerKeyOf(user, req)
    if (viewer) {
      const src = activeSourceOf(video)
      await recordWatchEvent({
        videoSlug: slug,
        userId: user.id,
        viewerKey: viewer,
        kind: body?.event === 'start' || body?.event === 'heartbeat' || body?.event === 'complete' || body?.event === 'resume' ? body.event : 'heartbeat',
        positionSeconds,
        durationSeconds,
        playbackSource: src?.kind === 'hosted' ? src.provider : 'youtube',
      }).catch(() => {})
    }

    return ok({ progress: row })
  })
}

export async function PUT(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser().catch(() => null)
    if (!user) return errors.unauthorized()
    const body = (await req.json().catch(() => null)) as { videoSlug?: string; action?: string } | null
    const slug = String(body?.videoSlug ?? '')
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) return fail('Invalid video slug.')
    if (body?.action !== 'reset') return fail('Unsupported action.')
    const row = await resetProgress(user.id, slug)
    if (!row) return errors.notFound('Progress')
    return ok({ progress: row })
  })
}
