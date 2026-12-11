import type { WfVideo } from './wf-store'
import type { WfVideoDTO } from '@/lib/types'

/**
 * Shared WfVideo → WfVideoDTO mapper used by the public library route and
 * the watch route (kept in a lib module so route files never import each
 * other — Next.js route modules must stay independently addressable).
 */

const YT_THUMB = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

export function videoOut(v: WfVideo, categoryName: string | null, views?: number): WfVideoDTO {
  return {
    id: v.id,
    title: v.title,
    slug: v.slug,
    youtubeUrl: v.youtubeUrl,
    videoId: v.videoId,
    shortDescription: v.shortDescription,
    fullDescription: v.fullDescription,
    supporting: {
      steps: v.supporting?.steps ?? [],
      notes: v.supporting?.notes ?? [],
      links: v.supporting?.links ?? [],
    },
    chapters: v.chapters ?? [],
    categorySlug: v.categorySlug,
    categoryName,
    thumbnailUrl: v.thumbnailUrl ?? YT_THUMB(v.videoId),
    creatorName: v.creatorName,
    creatorLogoUrl: v.creatorLogoUrl,
    durationText: v.durationText,
    isFeatured: v.isFeatured,
    status: v.status,
    displayOrder: v.displayOrder,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    ...(views !== undefined ? { views } : {}),
  }
}
