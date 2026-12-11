import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import {
  buildWfVideo,
  saveWfVideo,
  getWfVideo,
  getWfVideoById,
  deleteWfVideo,
  listWfVideosAll,
  listWfCategories,
  buildWfCategory,
  saveWfCategory,
  getWfCategory,
  deleteWfCategory,
  getWfSettings,
  setWfSettings,
  wfAllViewStats,
  ensureDefaultWfCategories,
  type WfVideoInput,
  type WfCategoryInput,
} from '@/lib/wf-store'
import { videoOut } from '@/lib/wf-dto'
import type { WfCategoryDTO } from '@/lib/types'

/**
 * Admin → Website Features Management (spec §5.6/§5.7/§9.3).
 *
 * GET (default) → all videos (incl. drafts) + categories + view analytics
 * POST   { kind:'video', input }    → create video
 * POST   { kind:'category', input } → create category (also seeds defaults on first call)
 * PATCH  { kind:'video', id, input }    → edit (replace YouTube URL etc.)
 * PATCH  { kind:'category', id, input } → edit
 * PATCH  { kind:'featured', slug }      → set the featured video
 * DELETE ?video=<slug> → delete video after confirmation (client confirms)
 * DELETE ?category=<slug> → delete category (videos keep running, category cleared)
 */
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    await ensureDefaultWfCategories()

    const [videos, categories, settings, stats] = await Promise.all([
      listWfVideosAll(),
      listWfCategories(),
      getWfSettings(),
      wfAllViewStats(),
    ])

    const catBySlug = new Map(categories.map((c) => [c.slug, c]))
    const catDtos: WfCategoryDTO[] = categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      icon: c.icon,
      displayOrder: c.displayOrder,
      isPublished: c.isPublished,
      videoCount: videos.filter((v) => v.categorySlug === c.slug).length,
    }))

    const videoDtos = videos.map((v) => ({
      ...videoOut(v, v.categorySlug ? catBySlug.get(v.categorySlug)?.name ?? null : null, stats[v.slug]?.unique ?? 0),
      thumbnailUrl: v.thumbnailUrl, // raw value (may be null) for the admin editor
    }))

    return ok({ videos: videoDtos, categories: catDtos, featuredSlug: settings.featuredSlug })
  })
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    const body = (await req.json().catch(() => null)) as
      | { kind: 'video'; input: WfVideoInput }
      | { kind: 'category'; input: WfCategoryInput }
      | null
    if (!body || (body.kind !== 'video' && body.kind !== 'category')) return fail('Invalid request.')

    if (body.kind === 'category') {
      const built = await buildWfCategory(body.input ?? {})
      if (!built.ok) return fail(built.error)
      if (await getWfCategory(built.category.slug)) return fail('A category with this name already exists.')
      await saveWfCategory(built.category)
      return ok({ category: built.category })
    }

    const input = body.input ?? ({} as WfVideoInput)
    const built = await buildWfVideo(input, admin.id)
    if (!built.ok) return fail(built.error)
    if (built.video.categorySlug && !(await getWfCategory(built.video.categorySlug))) {
      return fail('Category not found.')
    }
    await saveWfVideo(built.video)
    // First published video with no featured setting → feature it.
    const settings = await getWfSettings()
    if (!settings.featuredSlug && built.video.status === 'published') {
      await setWfSettings({ featuredSlug: built.video.slug })
    }
    return ok({ video: built.video })
  })
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    const body = (await req.json().catch(() => null)) as
      | { kind: 'video'; id: string; input: WfVideoInput }
      | { kind: 'category'; id: string; input: WfCategoryInput }
      | { kind: 'featured'; slug: string | null }
      | null
    if (!body) return fail('Invalid request.')

    if (body.kind === 'featured') {
      if (body.slug) {
        const target = await getWfVideo(body.slug)
        if (!target) return fail('Video not found.')
        await setWfSettings({ featuredSlug: body.slug })
      } else {
        await setWfSettings({ featuredSlug: null })
      }
      return ok({ success: true })
    }

    if (body.kind === 'video' && typeof body.id === 'string') {
      const existing = await getWfVideoById(body.id)
      if (!existing) return errors.notFound('Video')
      const built = await buildWfVideo(body.input ?? {}, admin.id, existing)
      if (!built.ok) return fail(built.error)
      if (built.video.categorySlug && !(await getWfCategory(built.video.categorySlug))) {
        return fail('Category not found.')
      }
      await saveWfVideo(built.video)
      return ok({ video: built.video })
    }

    if (body.kind === 'category' && typeof body.id === 'string') {
      const categories = await listWfCategories()
      const existing = categories.find((c) => c.id === body.id)
      if (!existing) return errors.notFound('Category')
      const built = await buildWfCategory(body.input ?? {}, existing)
      if (!built.ok) return fail(built.error)
      if (built.category.slug !== existing.slug && (await getWfCategory(built.category.slug))) {
        return fail('A category with this name already exists.')
      }
      await saveWfCategory(built.category)
      if (built.category.slug !== existing.slug) {
        await deleteWfCategory(existing.slug)
      }
      return ok({ category: built.category })
    }

    return fail('Unsupported action.')
  })
}

export async function DELETE(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    const videoSlug = req.nextUrl.searchParams.get('video')
    const categorySlug = req.nextUrl.searchParams.get('category')
    if (!videoSlug && !categorySlug) return fail('Nothing to delete.')

    if (videoSlug) {
      if (!/^[a-z0-9-]{2,80}$/.test(videoSlug)) return fail('Invalid video slug.')
      const video = await getWfVideo(videoSlug)
      if (!video) return errors.notFound('Video')
      await deleteWfVideo(videoSlug)
      const settings = await getWfSettings()
      if (settings.featuredSlug === videoSlug) await setWfSettings({ featuredSlug: null })
      return ok({ success: true })
    }

    if (categorySlug) {
      if (!/^[a-z0-9-]{2,80}$/.test(categorySlug)) return fail('Invalid category slug.')
      const cat = await getWfCategory(categorySlug)
      if (!cat) return errors.notFound('Category')
      await deleteWfCategory(categorySlug)
      // Videos in the deleted category keep running with category cleared —
      // safer than cascade-deleting admin content (spec: safe delete).
      const videos = await listWfVideosAll()
      for (const v of videos.filter((x) => x.categorySlug === categorySlug)) {
        v.categorySlug = null
        await saveWfVideo(v)
      }
      return ok({ success: true })
    }

    return fail('Unsupported action.')
  })
}
