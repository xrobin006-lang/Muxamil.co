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
} from '@/lib/wf-store'
import { videoOut } from '@/lib/wf-dto'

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

    // Related: same category first, then other recent videos.
    const related = ordered
      .filter((v) => v.slug !== slug)
      .sort((a, b) => {
        const aCat = a.categorySlug === video.categorySlug ? 0 : 1
        const bCat = b.categorySlug === video.categorySlug ? 0 : 1
        if (aCat !== bCat) return aCat - bCat
        return Date.parse(b.createdAt) - Date.parse(a.createdAt)
      })
      .slice(0, 6)
      .map((v) => videoOut(v, v.categorySlug ? categories.find((c) => c.slug === v.categorySlug)?.name ?? null : null))
    dto.related = related

    // Count a page view (per viewer; admins previewing don't count).
    if (video.status === 'published' && user?.role !== 'admin') {
      const viewer = viewerHashToKey(viewerKey(user?.id ?? null, req.headers.get('x-mux-visitor')))
      await recordWfView(slug, viewer)
    }

    return ok({ video: dto })
  })
}
