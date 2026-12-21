'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, ExternalLink, Play, Video } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getSocialVideoLabel, getSocialVideoTint } from '@/lib/social-video'
import type { SocialVideoEmbedDTO } from '@/lib/types'

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/

function resolvedMode(video: SocialVideoEmbedDTO): 'iframe' | 'file' | 'external' {
  if (video.mode) return video.mode
  if (video.provider === 'direct') return 'file'
  if (video.provider === 'external') return 'external'
  return video.embedUrl ? 'iframe' : 'external'
}

function playerSource(video: SocialVideoEmbedDTO, parentHost: string): string {
  if (video.provider !== 'twitch' || !video.embedUrl.includes('__MUX_PARENT__')) return video.embedUrl
  return video.embedUrl.replaceAll('__MUX_PARENT__', encodeURIComponent(parentHost))
}

export function SocialVideoEmbed({ video, className }: { video: SocialVideoEmbedDTO; className?: string }) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [failedThumbnailUrl, setFailedThumbnailUrl] = useState<string | null>(null)
  const [parentHost, setParentHost] = useState('muxamil-co.vercel.app')
  useEffect(() => {
    if (typeof window !== 'undefined') setParentHost(window.location.hostname)
  }, [])
  const mode = resolvedMode(video)
  const label = getSocialVideoLabel(video.provider, video.platformName)
  const tint = getSocialVideoTint(video.provider)
  const thumb = video.thumbnailUrl ?? (video.provider === 'youtube' && YT_ID_RE.test(video.videoId)
    ? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg` : null)
  const source = playerSource(video, parentHost)
  const portrait = video.aspectRatio === '9:16' || (video.aspectRatio === 'auto' && ['tiktok'].includes(video.provider))
  const frameStyle = portrait
    ? { aspectRatio: '9 / 16', width: 'min(100%, 420px, calc(78svh * 9 / 16))', marginInline: 'auto' as const }
    : { aspectRatio: '16 / 9', width: 'min(100%, calc(78svh * 16 / 9))', marginInline: 'auto' as const }

  if (mode === 'external') {
    return (
      <div className={cn('flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-gradient-to-br from-neutral-950 to-neutral-800 p-5 text-center text-white', className)}>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10"><Video className="h-6 w-6" aria-hidden="true" /></span>
        <div className="space-y-1">
          <p className="text-sm font-semibold">Video on {label}</p>
          <p className="mx-auto max-w-sm text-xs text-white/70">This platform does not expose a compatible public embed for this link. Open the original video to watch it in the provider's app or website.</p>
        </div>
        <a href={video.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-neutral-900 hover:bg-white/90">
          Open video <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>
    )
  }

  if (mode === 'file') {
    return (
      <div className={cn('w-full min-w-0 overflow-hidden rounded-xl bg-black', className)}>
        {!failed ? (
          <video src={video.url} controls playsInline preload="metadata" className="mx-auto block max-h-[78svh] w-full bg-black object-contain" onError={() => setFailed(true)}>
            Your browser cannot play this video. <a href={video.url}>Open the original file.</a>
          </video>
        ) : (
          <div className="flex aspect-video flex-col items-center justify-center gap-3 p-5 text-center text-white" role="alert">
            <AlertCircle className="h-7 w-7 text-white/70" aria-hidden="true" />
            <p className="text-sm">This video file cannot be played by this browser.</p>
            <a href={video.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black">Open original file <ExternalLink className="h-4 w-4" /></a>
          </div>
        )}
      </div>
    )
  }

  if (failed) {
    return (
      <div className={cn('flex aspect-video w-full flex-col items-center justify-center gap-2.5 rounded-xl bg-black/90 p-5 text-center', className)} role="alert">
        <AlertCircle className="h-7 w-7 text-white/70" aria-hidden="true" />
        <p className="max-w-xs text-sm text-white/75">The provider did not allow this video to play inside Muxamil. It may be private, deleted, region-restricted, or embedding may be disabled.</p>
        <a href={video.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-white underline underline-offset-4">Open on {label} <ExternalLink className="h-3 w-3" aria-hidden="true" /></a>
      </div>
    )
  }

  if (!loaded) {
    return (
      <button type="button" onClick={() => setLoaded(true)} style={frameStyle}
        className={cn('group relative mx-auto block max-w-full overflow-hidden rounded-xl bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
        aria-label={`Play video on ${label}`}>
        {thumb && failedThumbnailUrl !== thumb ? (
          <img src={thumb} alt="" className="absolute inset-0 h-full w-full object-contain opacity-90 transition group-hover:opacity-100" loading="lazy" onError={() => setFailedThumbnailUrl(thumb)} />
        ) : <span className="absolute inset-0 bg-gradient-to-br from-violet-950 via-neutral-950 to-black" aria-hidden="true" />}
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-neutral-900 shadow-xl transition-transform group-hover:scale-110"><Play className="ml-1 h-6 w-6" fill="currentColor" aria-hidden="true" /></span>
        </span>
        <span className={cn('absolute bottom-2 left-2 rounded-md bg-black/75 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide', tint)}>{label}</span>
        <span className="absolute right-2 top-2 rounded-md bg-black/70 p-1.5 text-white" aria-hidden="true"><ExternalLink className="h-3.5 w-3.5" /></span>
      </button>
    )
  }

  return (
    <div className={cn('relative mx-auto min-w-0 max-w-full overflow-hidden rounded-xl bg-black', className)} style={frameStyle}>
      <iframe key={`${video.provider}:${video.videoId}`} src={source} title={`Video on ${label}`} className="absolute inset-0 block h-full w-full border-0" allow="autoplay; accelerometer; clipboard-write; encrypted-media; picture-in-picture; fullscreen; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading="lazy" onError={() => setFailed(true)} />
      <a href={video.url} target="_blank" rel="noopener noreferrer" aria-label={`Open original video on ${label}`} title={`Open original video on ${label}`} className="absolute right-2 top-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/20 hover:bg-black/85"><ExternalLink className="h-4 w-4" aria-hidden="true" /></a>
    </div>
  )
}
