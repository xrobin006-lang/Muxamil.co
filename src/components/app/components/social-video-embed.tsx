'use client'

import { useState } from 'react'
import { AlertCircle, ExternalLink, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SOCIAL_VIDEO_LABELS, SOCIAL_VIDEO_TINT } from '@/lib/social-video'
import type { SocialVideoEmbedDTO } from '@/lib/types'

/**
 * Embedded social video inside posts (spec §8.3).
 *
 * - Lazy facade: thumbnail (custom banner or provider artwork) + play
 *   button; the iframe only loads on click — never on page view.
 * - Plays through the provider's OFFICIAL embed player; responsive 16:9
 *   with no layout overflow.
 * - Provider restrictions (private/deleted/non-embeddable) surface as the
 *   required graceful fallback with an external-link escape hatch.
 * - YouTube renders from youtube-nocookie.com (CSP frame-src allow-listed).
 *   Facebook/Instagram/Vimeo embeds are also frame-src allow-listed via
 *   next.config.ts (added with this feature).
 */

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/

export function SocialVideoEmbed({ video, className }: { video: SocialVideoEmbedDTO; className?: string }) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [failedThumbnailUrl, setFailedThumbnailUrl] = useState<string | null>(null)

  // Derive a thumbnail when the admin didn't pick a custom banner.
  const thumb =
    video.thumbnailUrl ??
    (video.provider === 'youtube' && YT_ID_RE.test(video.videoId)
      ? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
      : null)

  if (failed) {
    return (
      <div className={cn('flex aspect-video w-full flex-col items-center justify-center gap-2.5 rounded-xl bg-black/90 text-center', className)} role="alert">
        <AlertCircle className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
        <p className="max-w-xs text-sm text-muted-foreground">
          This video is currently unavailable. Please check back later.
        </p>
        <a
          href={video.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
        >
          Open on {SOCIAL_VIDEO_LABELS[video.provider]}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>
    )
  }

  if (!loaded) {
    return (
      <button
        type="button"
        onClick={() => setLoaded(true)}
        className={cn(
          'group relative block aspect-video w-full overflow-hidden rounded-xl bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
        aria-label={`Play video on ${SOCIAL_VIDEO_LABELS[video.provider]}`}
      >
        {thumb && failedThumbnailUrl !== thumb ? (
          <img
            src={thumb}
            alt=""
            className="h-full w-full object-cover opacity-85 transition group-hover:opacity-100"
            loading="lazy"
            onError={() => setFailedThumbnailUrl(thumb)}
          />
        ) : (
          <span className="absolute inset-0 bg-gradient-to-br from-violet-950 via-neutral-950 to-black" aria-hidden="true" />
        )}
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-neutral-900 shadow-xl transition-transform group-hover:scale-110">
            <Play className="ml-1 h-6 w-6" fill="currentColor" aria-hidden="true" />
          </span>
        </span>
        <span className={cn('absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide', SOCIAL_VIDEO_TINT[video.provider])}>
          {SOCIAL_VIDEO_LABELS[video.provider]}
        </span>
      </button>
    )
  }

  return (
    <div className={cn('relative isolate aspect-video w-full min-w-0 overflow-hidden rounded-xl bg-black', className)}>
      <iframe
        key={video.videoId}
        src={video.embedUrl}
        title={`Video on ${SOCIAL_VIDEO_LABELS[video.provider]}`}
        className="absolute inset-0 block h-full w-full border-0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  )
}
