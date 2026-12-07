'use client'

import { useMemo, useState } from 'react'
import { Play, Video } from 'lucide-react'

type VideoInfo = { provider: 'youtube' | 'vimeo' | 'facebook'; embedUrl: string; thumbnail: string | null }

function parseVideoUrl(raw: string): VideoInfo | null {
  try {
    const url = new URL(raw)
    if (!['https:', 'http:'].includes(url.protocol)) return null
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '')
    if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) {
      const id = host === 'youtu.be' ? url.pathname.split('/').filter(Boolean)[0] :
        url.searchParams.get('v') || url.pathname.match(/\/(?:embed|shorts|live)\/([^/?]+)/)?.[1]
      if (!id || !/^[\w-]{6,20}$/.test(id)) return null
      return { provider: 'youtube', embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
    }
    if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) {
      const id = url.pathname.match(/\/(\d+)/)?.[1]
      if (!id) return null
      return { provider: 'vimeo', embedUrl: `https://player.vimeo.com/video/${id}?autoplay=1`, thumbnail: null }
    }
    if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch') {
      return { provider: 'facebook', embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url.toString())}&show_text=false&autoplay=true`, thumbnail: null }
    }
    return null
  } catch { return null }
}

export function PostVideoEmbed({ url, thumbnailUrl }: { url: string; thumbnailUrl?: string | null }) {
  const video = useMemo(() => parseVideoUrl(url), [url])
  const [playing, setPlaying] = useState(false)
  if (!video) return null
  return (
    <div className="px-4 pt-3 sm:px-5">
      {playing ? (
        <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
          <iframe src={video.embedUrl} title={`${video.provider} video`} className="absolute inset-0 h-full w-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
        </div>
      ) : (
        <button type="button" onClick={() => setPlaying(true)} className="group relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border bg-muted text-left" aria-label={`Play ${video.provider} video`}>
          {(thumbnailUrl || video.thumbnail) ? <img src={thumbnailUrl || video.thumbnail || ''} alt="Video thumbnail" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" onError={(e) => { e.currentTarget.style.display = 'none' }} /> : <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-muted to-muted/60"><Video className="h-12 w-12 text-muted-foreground/40" /></div>}
          <span className="relative z-10 flex h-14 w-14 items-center justify-center rounded-full bg-black/75 text-white shadow-lg ring-1 ring-white/30 transition-transform group-hover:scale-105"><Play className="ml-1 h-6 w-6 fill-current" /></span>
          <span className="absolute bottom-2 left-3 rounded-md bg-black/65 px-2 py-1 text-[11px] font-medium text-white">Play video · {video.provider}</span>
        </button>
      )}
    </div>
  )
}

export function isSupportedPostVideo(url: string): boolean { return !!parseVideoUrl(url) }
