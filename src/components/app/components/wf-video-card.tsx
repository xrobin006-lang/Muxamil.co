'use client'

import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Play, Star, Clock3 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FormattedText } from './formatted-text'
import type { WfVideoDTO } from '@/lib/types'

/**
 * Learning Hub video card (spec §5.3) — consistent 16:9 thumbnail, title,
 * description, duration, category, optional creator, featured + new badges.
 */

const isNew = (createdAt: string) => Date.now() - Date.parse(createdAt) < 7 * 24 * 60 * 60 * 1000

export function WfVideoCard({
  video,
  onOpen,
  featured = false,
}: {
  video: WfVideoDTO
  onOpen: (slug: string) => void
  featured?: boolean
}) {
  const thumbnailUrl = video.thumbnailUrl ?? (video.videoId ? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg` : null)
  const [failedThumbnailUrl, setFailedThumbnailUrl] = useState<string | null>(null)
  const showThumbnail = !!thumbnailUrl && failedThumbnailUrl !== thumbnailUrl

  return (
    <button
      type="button"
      onClick={() => onOpen(video.slug)}
      className={cn(
        'group flex w-full flex-col overflow-hidden rounded-xl border bg-card text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        featured && 'sm:flex-row',
      )}
      aria-label={`Watch: ${video.title}`}
    >
      {/* Thumbnail */}
      <div className={cn('relative aspect-video w-full shrink-0 overflow-hidden bg-muted', featured && 'sm:w-64 lg:w-80')}>
        {showThumbnail ? (
          <img
            src={thumbnailUrl!}
            alt=""
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
            loading="lazy"
            onError={() => setFailedThumbnailUrl(thumbnailUrl)}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-violet-950 via-slate-950 to-fuchsia-950" aria-hidden="true">
            <Play className="h-9 w-9 text-white/80" fill="currentColor" />
          </div>
        )}
        <span className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600/95 text-white shadow-lg">
            <Play className="ml-0.5 h-5 w-5" fill="currentColor" aria-hidden="true" />
          </span>
        </span>
        {video.durationText && (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
            {video.durationText}
          </span>
        )}
      </div>

      {/* Meta */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {video.isFeatured && (
            <Badge className="h-5 gap-1 bg-amber-500/15 px-1.5 text-[10px] text-amber-700 hover:bg-amber-500/15 dark:text-amber-400">
              <Star className="h-3 w-3" fill="currentColor" aria-hidden="true" />
              Featured
            </Badge>
          )}
          {isNew(video.createdAt) && (
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
              New
            </Badge>
          )}
          {video.categoryName && (
            <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-medium">
              {video.categoryName}
            </Badge>
          )}
        </div>
        <h3 className={cn('line-clamp-2 font-semibold leading-snug tracking-tight', featured ? 'text-base sm:text-lg' : 'text-sm')} dir="auto">
          <FormattedText text={video.title} inline />
        </h3>
        {video.shortDescription && (
          <p className={cn('line-clamp-2 text-xs leading-relaxed text-muted-foreground', featured && 'text-sm')} dir="auto">
            <FormattedText text={video.shortDescription} inline />
          </p>
        )}
        <div className="mt-auto flex items-center gap-2 pt-1 text-[11px] text-muted-foreground">
          {video.creatorName && (
            <span className="flex min-w-0 items-center gap-1.5">
              {video.creatorLogoUrl ? (
                 
                <img src={video.creatorLogoUrl} alt="" className="h-4 w-4 rounded-full object-cover" loading="lazy" />
              ) : null}
              <span className="truncate" dir="auto">{video.creatorName}</span>
            </span>
          )}
          {video.views !== undefined && (
            <span className="flex items-center gap-1">
              <Clock3 className="h-3 w-3" aria-hidden="true" />
              {video.views} views
            </span>
          )}
        </div>
      </div>
    </button>
  )
}
