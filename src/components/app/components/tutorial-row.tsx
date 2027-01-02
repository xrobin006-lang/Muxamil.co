'use client'

import { SmartIcon } from '@/lib/learning/icon-component'
import { smartTutorialIcon, CATEGORY_ICON_FALLBACK } from '@/lib/learning/icons'
import { Play, ChevronRight, Clock3, Bookmark } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FormattedText } from './formatted-text'
import type { WfVideoDTO } from '@/lib/types'

/**
 * Learning Hub tutorial row (spec §5.2) — ONE tutorial per horizontal row:
 *
 *   [icon] | title / description / category·duration | [play] >
 *
 * Compact but readable: consistent row height, consistent icon container,
 * aligned description, subtle category label, aligned play indicator.
 * Desktop rows cap at a readable max content width; mobile rows stay
 * comfortable and tappable. No 16:9 thumbnails in the listing (spec §5.1).
 *
 * Artwork priority (spec §5.5): admin custom image > admin-selected icon >
 * automatic smart icon (title/category/feature/tags) > category default.
 */
export function TutorialRow({
  video,
  onOpen,
  bookmarked,
  progressPct,
  progressLabel,
}: {
  video: WfVideoDTO
  onOpen: (slug: string) => void
  bookmarked?: boolean
  /** 0..100 — thin bar under the row when this user has progress. */
  progressPct?: number
  progressLabel?: string
}) {
  // Artwork resolution — priority order per spec §5.5. The icon key is
  // resolved here; the actual component render goes through the stable
  // <SmartIcon> wrapper (module-level map lookup, render-safe).
  const iconKey = smartTutorialIcon({
    title: video.title,
    categoryName: video.categoryName,
    featureName: video.featureName,
    tags: video.tags,
    iconKey: video.artworkIcon ?? CATEGORY_ICON_FALLBACK[video.categorySlug ?? ''] ?? null,
  })

  return (
    <button
      type="button"
      onClick={() => onOpen(video.slug)}
      aria-label={`Open tutorial: ${video.title}`}
      className={cn(
        'group relative flex w-full items-center gap-3.5 rounded-xl border border-border/80 bg-card px-3.5 py-3 text-left shadow-sm',
        'transition-all duration-200 hover:border-violet-500/40 hover:bg-violet-500/[0.03] hover:shadow-md',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'min-h-[64px]',
      )}
    >
      {/* LEFT — icon container (consistent 40x40, accent bg) */}
      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
        {video.artworkUrl ? (
          // Admin custom image — optimized upload; fixed container so any
          // aspect ratio stays consistent.
          <img
            src={video.artworkUrl}
            alt=""
            loading="lazy"
            className="h-10 w-10 rounded-lg object-cover"
            onError={(e) => {
              // Never display a broken image — fall back to the icon layer.
              const img = e.currentTarget
              img.style.display = 'none'
              if (img.previousElementSibling instanceof HTMLElement) img.previousElementSibling.style.display = ''
            }}
            // hidden-then-shown approach: the icon sits underneath the image
          />
        ) : null}
        <SmartIcon icon={iconKey} className="h-5 w-5" aria-hidden="true" style={{ display: video.artworkUrl ? 'none' : undefined }} />
        {bookmarked && (
          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-violet-600 text-white" aria-label="Saved">
            <Bookmark className="h-2.5 w-2.5" fill="currentColor" aria-hidden="true" />
          </span>
        )}
      </span>

      {/* CENTER — title / description / meta */}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold leading-snug tracking-tight" dir="auto">
          <FormattedText text={video.title} inline />
        </span>
        {video.shortDescription && (
          <span className="mt-0.5 block truncate text-xs leading-relaxed text-muted-foreground" dir="auto">
            <FormattedText text={video.shortDescription} inline />
          </span>
        )}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground/90">
          {video.categoryName && <span>{video.categoryName}</span>}
          {video.durationText && (
            <span className="inline-flex items-center gap-1 normal-case tracking-normal">
              <Clock3 className="h-3 w-3" aria-hidden="true" />
              {video.durationText}
            </span>
          )}
          <span className="normal-case tracking-normal text-violet-600/80 dark:text-violet-400/80">Video guide</span>
          {progressLabel && (
            <span className="normal-case tracking-normal text-amber-700 dark:text-amber-400" aria-label={`Resume at ${progressLabel}`}>
              Resume {progressLabel}
            </span>
          )}
        </span>
      </span>

      {/* RIGHT — play indicator + chevron */}
      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
        <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-background transition-colors group-hover:border-violet-500/50 group-hover:text-violet-600 dark:group-hover:text-violet-400">
          <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
        </span>
        <ChevronRight className="h-4 w-4 opacity-60 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>

      {/* Continue-watching progress bar (thin, bottom edge) */}
      {typeof progressPct === 'number' && progressPct > 0 && (
        <span
          aria-hidden="true"
          className="absolute inset-x-3 bottom-0 h-[3px] overflow-hidden rounded-full bg-muted"
        >
          <span
            className="block h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-[width] duration-500"
            style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }}
          />
        </span>
      )}
    </button>
  )
}
