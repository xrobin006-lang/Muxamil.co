import { NextRequest } from 'next/server'
import { ok, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import {
  listWfCategories,
  listWfVideosPublished,
  getWfSettings,
  type WfVideo,
  type WfCategory,
} from '@/lib/wf-store'
import { videoOut } from '@/lib/wf-dto'
import type { WfCategoryDTO } from '@/lib/types'

/**
 * Public Learning Hub library (spec §5.3).
 *
 * Only PUBLISHED videos and PUBLISHED categories are returned; drafts and
 * unpublished categories stay private regardless of caller. The admin view
 * uses /api/admin/website-features which returns everything.
 */


export async function GET(req: NextRequest) {
  return guard(async () => {
    // Signed-in or anonymous both see the public library (spec §5.1) — the
    // endpoint is public; no auth error for visitors.
    const user = await getActiveUser().catch(() => null)

    const [categories, videos, settings] = await Promise.all([
      listWfCategories(),
      listWfVideosPublished(),
      getWfSettings(),
    ])

    const publishedCats = categories.filter((c) => c.isPublished)
    const catBySlug = new Map<string, WfCategory>(publishedCats.map((c) => [c.slug, c]))

    const catDtos: WfCategoryDTO[] = publishedCats.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      icon: c.icon,
      displayOrder: c.displayOrder,
      isPublished: c.isPublished,
      videoCount: videos.filter((v) => v.categorySlug === c.slug).length,
    }))

    const videoDtos = videos
      .filter((v) => !v.categorySlug || catBySlug.has(v.categorySlug))
      .map((v) => videoOut(v, v.categorySlug ? catBySlug.get(v.categorySlug)?.name ?? null : null))

    // Featured slug must point at a currently-published video.
    const featuredSlug =
      settings.featuredSlug && videoDtos.some((v) => v.slug === settings.featuredSlug)
        ? settings.featuredSlug
        : videoDtos.find((v) => v.isFeatured)?.slug ?? videoDtos[0]?.slug ?? null

    // v1.3: the caller's own progress + bookmarks ride along in the same
    // response (one round trip; anonymous visitors get neither).
    let progress: Array<Record<string, unknown>> | undefined
    let bookmarkedSlugs: string[] | undefined
    if (user) {
      const { listProgressForUser, listBookmarks } = await import('@/lib/learning/learning-store')
      const [prog, bookmarks] = await Promise.all([
        listProgressForUser(user.id).catch(() => []),
        listBookmarks(user.id).catch(() => []),
      ])
      progress = prog.map((p) => ({
        videoSlug: p.videoSlug,
        positionSeconds: p.positionSeconds,
        durationSeconds: p.durationSeconds,
        completionPct: p.completionPct,
        completed: p.completed,
        updatedAt: p.updatedAt,
      }))
      bookmarkedSlugs = bookmarks.map((b) => b.videoSlug)
    }

    return ok({ categories: catDtos, videos: videoDtos, featuredSlug, ...(progress ? { progress } : {}), ...(bookmarkedSlugs ? { bookmarkedSlugs } : {}) })
  })
}
