'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Loader2, Maximize2, Play } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Responsive 16:9 YouTube player (spec §5.5) used by the Learning Hub watch
 * page and status viewer previews.
 *
 * - Click-to-load facade (thumbnail + play button) so no YouTube player is
 *   initialized until the user wants it (performance + privacy).
 * - Official IFrame embed at youtube-nocookie.com (privacy-enhanced, the
 *   single frame-src host allowed by the CSP).
 * - Detects unavailable videos through the iframe onError path and shows the
 *   required fallback: "This video is currently unavailable. Please check
 *   back later."
 * - All player controls (play/pause, volume, fullscreen, speed, quality)
 *   remain YouTube's official controls.
 */

export function YouTubePlayer({
  videoId,
  title,
  thumbnailUrl,
  className,
  autoLoad = false,
}: {
  videoId: string
  title: string
  thumbnailUrl: string
  className?: string
  /** Skip the click-to-load facade (watch page loads after a user click). */
  autoLoad?: boolean
}) {
  const [loaded, setLoaded] = useState(autoLoad)
  const [failed, setFailed] = useState(false)
  const [iframeReady, setIframeReady] = useState(false)
  const frameRef = useRef<HTMLIFrameElement | null>(null)

  // Derived-previous pattern: when the video changes mid-mount, reset the
  // per-video state during render (React-recommended instead of an effect).
  const [prevVideoId, setPrevVideoId] = useState(videoId)
  if (prevVideoId !== videoId) {
    setPrevVideoId(videoId)
    setLoaded(autoLoad)
    setFailed(false)
    setIframeReady(false)
  }

  const src = `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1`

  if (failed) {
    return (
      <div className={cn('flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl bg-black text-center', className)} role="alert">
        <AlertCircle className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <p className="max-w-xs text-sm text-muted-foreground">
          This video is currently unavailable. Please check back later.
        </p>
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
        aria-label={`Play video: ${title}`}
      >
        { }
        <img
          src={thumbnailUrl}
          alt=""
          className="h-full w-full object-cover opacity-80 transition group-hover:opacity-100"
          loading="lazy"
        />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600/95 text-white shadow-xl transition-transform group-hover:scale-110">
            <Play className="ml-1 h-7 w-7" fill="currentColor" aria-hidden="true" />
          </span>
        </span>
        <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
          YouTube
        </span>
      </button>
    )
  }

  return (
    <div className={cn('relative isolate aspect-video w-full min-w-0 overflow-hidden rounded-xl bg-black', className)}>
      {!iframeReady && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black" aria-hidden="true">
          <Loader2 className="h-6 w-6 animate-spin text-white/70" />
        </div>
      )}
      <iframe
        ref={frameRef}
        key={videoId}
        src={src}
        title={title}
        className="absolute inset-0 block h-full w-full border-0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading="lazy"
        onError={() => setFailed(true)}
        onLoad={() => setIframeReady(true)}
      />
    </div>
  )
}

/** Small fullscreen affordance hint used under the player. */
export function PlayerHint() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Maximize2 className="h-3 w-3" aria-hidden="true" />
      Use the player controls for fullscreen, speed and quality.
    </p>
  )
}
