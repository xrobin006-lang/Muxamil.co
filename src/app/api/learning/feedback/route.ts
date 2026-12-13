import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { saveFeedback, type FeedbackRating } from '@/lib/learning/learning-store'
import { getWfVideo } from '@/lib/wf-store'

/**
 * Tutorial feedback (spec §20). Optional, one row per user+video (re-submitting
 * updates instead of duplicating). Never forced.
 */

export async function POST(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser().catch(() => null)
    if (!user) return errors.unauthorized()

    const body = (await req.json().catch(() => null)) as {
      videoSlug?: string
      rating?: string
      message?: string
    } | null
    const slug = String(body?.videoSlug ?? '')
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) return fail('Invalid video slug.')
    const rating = body?.rating
    if (rating !== 'yes' && rating !== 'partial' && rating !== 'help') {
      return fail('Rating must be one of: yes, partial, help.')
    }

    const video = await getWfVideo(slug)
    if (!video || video.status !== 'published') return errors.notFound('Video')

    const row = await saveFeedback(slug, user.id, rating as FeedbackRating, String(body?.message ?? ''))
    return ok({ feedback: row })
  })
}
