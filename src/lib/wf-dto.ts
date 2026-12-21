import { activeSourceOf, type WfVideo } from './wf-store'
import type { TutorialSource } from '@/lib/video-hosting'
import type { WfVideoDTO } from '@/lib/types'

/**
 * Shared WfVideo → WfVideoDTO mapper used by the public library route and
 * the watch route (kept in a lib module so route files never import each
 * other — Next.js route modules must stay independently addressable).
 *
 * v1.3: the mapper is the ONLY place that resolves the additive fields into
 * DTO form — source, artwork, featureName, tags, related, subtitles — while
 * legacy fields keep their exact previous values for old records.
 */

const YT_THUMB = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

export function videoOut(v: WfVideo, categoryName: string | null, views?: number): WfVideoDTO {
  const src = activeSourceOf(v)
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
    thumbnailUrl: v.thumbnailUrl ?? (src?.kind === 'youtube' && v.videoId ? YT_THUMB(v.videoId) : null),
    creatorName: v.creatorName,
    creatorLogoUrl: v.creatorLogoUrl,
    durationText: v.durationText,
    isFeatured: v.isFeatured,
    status: v.status,
    displayOrder: v.displayOrder,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    // ---- v1.3 additive (resolved; absent on old records) ----
    source: src as TutorialSource | null,
    sourceLabel: src?.kind === 'hosted' ? `${src.provider}` : src?.kind === 'youtube' ? 'YouTube' : src?.kind === 'external' ? src.platformName : null,
    artworkIcon: v.artworkIcon ?? null,
    artworkUrl: v.artworkUrl ?? null,
    featureName: v.featureName ?? null,
    tags: v.tags ?? [],
    relatedSlugs: v.relatedSlugs ?? [],
    publishAt: v.publishAt ?? null,
    subtitles: (v.subtitles ?? []).map((s) => ({
      label: s.label,
      lang: s.lang,
      url: s.url,
      isDefault: !!s.isDefault,
    })),
    ...(views !== undefined ? { views } : {}),
  }
}
