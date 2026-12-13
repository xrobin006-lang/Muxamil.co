import { NextRequest } from 'next/server'
import { ok, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { viewerKey, viewerHashToKey } from '@/lib/feature-store'
import {
  getWfVideo,
  listWfVideosPublished,
  listWfCategories,
  recordWfView,
  wfViewStats,
  type WfVideo,
} from '@/lib/wf-store'
import { videoOut } from '@/lib/wf-dto'
import { recordWatchEvent } from '@/lib/learning/learning-store'
import { activeSourceOf } from '@/lib/wf-store'

/**
 * Individual video watch page data (spec §5.4).
 *
 * GET returns the video (only when published), related videos from the same
 * category, and prev/next navigation across the ordered library. Drafts
 * 404 for everyone except admins previewing their own work.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  return guard(async () => {
    const { slug } = await ctx.params
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) return errors.notFound('Video')

    const user = await getActiveUser().catch(() => null)
    const video = await getWfVideo(slug)
    if (!video) return errors.notFound('Video')

    if (video.status !== 'published' && user?.role !== 'admin') {
      return errors.notFound('Video')
    }

    const [categories, videos, stats] = await Promise.all([
      listWfCategories(),
      listWfVideosPublished(),
      wfViewStats(slug),
    ])
    const catName = video.categorySlug
      ? categories.find((c) => c.slug === video.categorySlug && c.isPublished)?.name ?? null
      : null

    const dto = videoOut(video, catName, stats.unique)

    // Prev/next across the published, ordered library.
    const ordered = videos // already featured-first + displayOrder
    const idx = ordered.findIndex((v) => v.slug === slug)
    const prev = idx > 0 ? ordered[idx - 1] : null
    const next = idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1] : null
    dto.prevSlug = prev?.slug ?? null
    dto.nextSlug = next?.slug ?? null

    // Related: admin-curated relatedSlugs first (when they resolve to
    // published videos), then same-category, then recent — never the current
    // tutorial, never drafts.
    const curated = (video.relatedSlugs ?? [])
      .map((s) => ordered.find((v) => v.slug === s))
      .filter((v): v is WfVideo => !!v && v.slug !== slug)
      .slice(0, 3)
    const curatedIds = new Set(curated.map((v) => v.slug))
    const fallbackRelated = ordered
      .filter((v) => v.slug !== slug && !curatedIds.has(v.slug))
      .sort((a, b) => {
        const aCat = a.categorySlug === video.categorySlug ? 0 : 1
        const bCat = b.categorySlug === video.categorySlug ? 0 : 1
        if (aCat !== bCat) return aCat - bCat
        return Date.parse(b.createdAt) - Date.parse(a.createdAt)
      })
      .slice(0, 6 - curated.length)
    const related = [...curated, ...fallbackRelated]
      .map((v) => videoOut(v, v.categorySlug ? categories.find((c) => c.slug === v.categorySlug)?.name ?? null : null))
    dto.related = related

    // Count a page view (per viewer; admins previewing don't count).
    if (video.status === 'published' && user?.role !== 'admin') {
      const viewer = viewerHashToKey(viewerKey(user?.id ?? null, req.headers.get('x-mux-visitor')))
      await recordWfView(slug, viewer)
      // v1.3: anonymous 'start' analytics event (auth progress is saved by
      // the learning route; here we only record playback starts).
      if (viewer) {
        const src = activeSourceOf(video)
        await recordWatchEvent({
          videoSlug: slug,
          userId: user?.id ?? null,
          viewerKey: viewer,
          kind: 'start',
          positionSeconds: 0,
          durationSeconds: 0,
          playbackSource: src?.kind === 'hosted' ? src.provider : 'youtube',
        }).catch(() => {})
      }
    }

    return ok({ video: dto })
  })
}
