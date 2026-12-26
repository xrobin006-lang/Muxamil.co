'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { AlertCircle, ExternalLink, Loader2, Maximize2, Minimize2, Play, Video } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getSocialVideoLabel, getSocialVideoTint, parseSocialVideo } from '@/lib/social-video'
import type { SocialVideoEmbedDTO } from '@/lib/types'
import { claimVideoPlayback, releaseVideoPlayback, useVideoPlaybackActive } from '@/lib/video-playback'

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/

type ResolvedMode = 'iframe' | 'file' | 'external'
type ResolverStatus = 'idle' | 'loading' | 'success' | 'failed'

function resolvedMode(video: SocialVideoEmbedDTO): ResolvedMode {
  if (video.mode) return video.mode
  if (video.provider === 'direct') return 'file'
  if (video.provider === 'external') return 'external'
  return video.embedUrl ? 'iframe' : 'external'
}

function playerSource(video: SocialVideoEmbedDTO, parentHost: string, resolvedEmbedUrl: string | null): string {
  const raw = resolvedEmbedUrl || video.embedUrl
  let source = raw
  if (video.provider === 'twitch' && source.includes('__MUX_PARENT__')) {
    source = source.replaceAll('__MUX_PARENT__', encodeURIComponent(parentHost))
  }
  if (!source) return source

  try {
    const url = new URL(source)
    // The click already came from Muxamil's Play control. These settings ask
    // supported providers to play inline; provider/browser policy still wins.
    if (['youtube', 'vimeo', 'facebook', 'tiktok', 'bilibili'].includes(video.provider)) {
      url.searchParams.set('autoplay', '1')
    } else if (video.provider === 'twitch') {
      url.searchParams.set('autoplay', 'true')
    }
    if (video.provider === 'youtube') url.searchParams.set('playsinline', '1')
    return url.toString()
  } catch {
    return source
  }
}

type XWidgetsWindow = Window & {
  twttr?: { widgets?: { load: (container?: HTMLElement) => void } }
}

let xWidgetsPromise: Promise<void> | null = null

function ensureXWidgets(): Promise<void> {
  const target = window as XWidgetsWindow
  if (target.twttr?.widgets?.load) return Promise.resolve()
  if (xWidgetsPromise) return xWidgetsPromise

  xWidgetsPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById('mux-x-widgets') as HTMLScriptElement | null
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('X widgets failed to load.')), { once: true })
      return
    }

    const script = document.createElement('script')
    script.id = 'mux-x-widgets'
    script.src = 'https://platform.x.com/widgets.js'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('X widgets failed to load.'))
    document.head.appendChild(script)
  }).catch((error) => {
    xWidgetsPromise = null
    throw error
  })

  return xWidgetsPromise
}

type InstagramEmbedsWindow = Window & {
  instgrm?: { Embeds?: { process?: () => void } }
}

let instagramEmbedsPromise: Promise<void> | null = null

function ensureInstagramEmbeds(): Promise<void> {
  const target = window as InstagramEmbedsWindow
  if (target.instgrm?.Embeds?.process) return Promise.resolve()
  if (instagramEmbedsPromise) return instagramEmbedsPromise

  instagramEmbedsPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById('mux-instagram-embed') as HTMLScriptElement | null
    const script = existing ?? document.createElement('script')
    if (existing?.dataset.muxReady === 'true') {
      resolve()
      return
    }
    script.addEventListener('load', () => {
      script.dataset.muxReady = 'true'
      resolve()
    }, { once: true })
    script.addEventListener('error', () => reject(new Error('Instagram embed script failed to load.')), { once: true })
    if (!existing) {
      script.id = 'mux-instagram-embed'
      script.src = 'https://www.instagram.com/embed.js'
      script.async = true
      const nonce = document.querySelector('script[nonce]')?.getAttribute('nonce')
      if (nonce) script.nonce = nonce
      document.head.appendChild(script)
    }
  }).catch((error) => {
    instagramEmbedsPromise = null
    throw error
  })

  return instagramEmbedsPromise
}
export function SocialVideoEmbed(props: { video: SocialVideoEmbedDTO; className?: string }) {
  const identity = `${props.video.url}|${props.video.thumbnailUrl ?? ''}`
  return <SocialVideoEmbedInstance key={identity} {...props} />
}

function SocialVideoEmbedInstance({ video, className }: { video: SocialVideoEmbedDTO; className?: string }) {
  const playbackId = useId()
  const isActive = useVideoPlaybackActive(playbackId)
  // Re-resolve legacy persisted records at render time. Older posts may have
  // stored mode='external' + an empty embedUrl before a provider adapter was
  // added. The original URL is authoritative; never trust stale embed metadata.
  const resolvedVideo = useMemo<SocialVideoEmbedDTO>(() => {
    const current = parseSocialVideo(video.url)
    if (!current) return video
    return {
      ...current,
      thumbnailUrl: video.thumbnailUrl ?? null,
    }
  }, [video.url, video.thumbnailUrl])

  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [failedThumbnailUrl, setFailedThumbnailUrl] = useState<string | null>(null)
  const [resolvedEmbedUrl, setResolvedEmbedUrl] = useState<string | null>(null)
  const [resolverStatus, setResolverStatus] = useState<ResolverStatus>('idle')
  const [parentHost, setParentHost] = useState('muxamil-co.vercel.app')
  const xEmbedRef = useRef<HTMLDivElement | null>(null)

  const instagramEmbedRef = useRef<HTMLDivElement | null>(null)
  const [xFullscreen, setXFullscreen] = useState(false)
  const toggleXFullscreen = async () => {
    const target = xEmbedRef.current?.parentElement
    if (!target) return
    if (document.fullscreenElement === target) {
      try { await document.exitFullscreen() } catch { /* Keep the X embed available. */ }
      setXFullscreen(false)
      return
    }
    if (xFullscreen) {
      setXFullscreen(false)
      return
    }
    try {
      if (typeof target.requestFullscreen !== 'function') throw new Error('Fullscreen API unavailable')
      await target.requestFullscreen()
      setXFullscreen(true)
    } catch {
      // Fallback for browsers that reject element fullscreen: expand inside Muxamil.
      setXFullscreen(true)
    }
  }
  useEffect(() => {
    if (!xFullscreen) return
    const target = xEmbedRef.current?.parentElement
    const onFullscreenChange = () => {
      if (document.fullscreenElement !== target) setXFullscreen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.fullscreenElement !== target) setXFullscreen(false)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [xFullscreen])
  useEffect(() => () => releaseVideoPlayback(playbackId), [playbackId])

  // Facebook's public share/story/permalink URLs and TikTok short URLs need
  // provider-side canonicalization. Resolve only after the visitor presses Play
  // to avoid making oEmbed calls for every item rendered in an infinite feed.
  useEffect(() => {
    const needsMetaResolver = resolvedVideo.provider === 'facebook' || resolvedVideo.provider === 'instagram'
    const needsTikTokResolver = resolvedVideo.provider === 'tiktok' && !resolvedVideo.embedUrl
    if (!loaded || !isActive || (!needsMetaResolver && !needsTikTokResolver)) return

    let cancelled = false
    const controller = new AbortController()

    fetch(`/api/video-embed?url=${encodeURIComponent(resolvedVideo.url)}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as { ok?: boolean; embedUrl?: string } | null
        if (!response.ok || !payload?.ok || typeof payload.embedUrl !== 'string') {
          throw new Error('Provider did not return a public embed player.')
        }
        return payload.embedUrl
      })
      .then((embedUrl) => {
        if (cancelled) return
        setResolvedEmbedUrl(embedUrl)
        setResolverStatus('success')
      })
      .catch(() => {
        if (cancelled) return
        setResolverStatus('failed')
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [loaded, isActive, resolvedVideo.provider, resolvedVideo.url, resolvedVideo.embedUrl])

  useEffect(() => {
    if (!loaded || !isActive || resolvedVideo.provider !== 'instagram' || resolverStatus !== 'success' || !resolvedEmbedUrl) return
    let cancelled = false
    ensureInstagramEmbeds().then(() => {
      if (cancelled) return
      const embeds = (window as InstagramEmbedsWindow).instgrm?.Embeds
      if (!embeds?.process) throw new Error('Instagram embed API is unavailable.')
      // The React-rendered blockquote is committed before this effect runs.
      embeds.process()
    }).catch(() => {
      if (!cancelled) setFailed(true)
    })
    return () => { cancelled = true }
  }, [loaded, isActive, resolvedVideo.provider, resolverStatus, resolvedEmbedUrl])
  useEffect(() => {
    if (!loaded || !isActive || resolvedVideo.provider !== 'x' || !xEmbedRef.current) return
    let cancelled = false
    const container = xEmbedRef.current
    const restrictFullscreen = () => {
      container.querySelectorAll('iframe').forEach((frame) => {
        // Keep the X embed fullscreen control enabled; the host iframe must grant this feature.
        const safeAllow = 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write'
        if (frame.getAttribute('allow') !== safeAllow) frame.setAttribute('allow', safeAllow)
        if (!frame.hasAttribute('allowfullscreen')) frame.setAttribute('allowfullscreen', 'true')
      })
    }
    const observer = new MutationObserver(restrictFullscreen)
    observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['allow', 'allowfullscreen'] })
    void ensureXWidgets().then(() => {
      if (cancelled) return
      ;(window as XWidgetsWindow).twttr?.widgets?.load(container)
      restrictFullscreen()
    }).catch(() => {
      // Keep the original-X link available if the provider script is blocked.
    })
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [loaded, isActive, resolvedVideo.provider, resolvedVideo.url])

  const label = getSocialVideoLabel(resolvedVideo.provider, resolvedVideo.platformName)
  const tint = getSocialVideoTint(resolvedVideo.provider)
  const thumb = resolvedVideo.thumbnailUrl ?? (resolvedVideo.provider === 'youtube' && YT_ID_RE.test(resolvedVideo.videoId)
    ? `https://i.ytimg.com/vi/${resolvedVideo.videoId}/hqdefault.jpg` : null)
  const isProviderResolver = resolvedVideo.provider === 'facebook' || resolvedVideo.provider === 'instagram' || (resolvedVideo.provider === 'tiktok' && !resolvedVideo.embedUrl)
  // Facebook share/post links must use the canonical iframe returned by Meta
  // oEmbed. Do not mount the guessed plugins/video.php URL while resolution is
  // pending or after it fails; that stale URL can show Facebook's false
  // "Video Unavailable" screen even when the post oEmbed endpoint can resolve it.
  const source = isProviderResolver
    ? (resolverStatus === 'success' ? playerSource(resolvedVideo, parentHost, resolvedEmbedUrl) : '')
    : playerSource(resolvedVideo, parentHost, null)
  const mode: ResolvedMode = isProviderResolver ? 'iframe' : resolvedMode(resolvedVideo)
  const portrait = resolvedVideo.aspectRatio === '9:16' || (resolvedVideo.aspectRatio === 'auto' && ['tiktok', 'instagram'].includes(resolvedVideo.provider))
  const frameStyle = portrait
    ? { aspectRatio: '9 / 16', width: 'min(100%, 420px, calc(78svh * 9 / 16))', marginInline: 'auto' as const }
    : { aspectRatio: '16 / 9', width: 'min(100%, calc(78svh * 16 / 9))', marginInline: 'auto' as const }

  if (mode === 'external') {
    return (
      <div className={cn('flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-gradient-to-br from-neutral-950 to-neutral-800 p-5 text-center text-white', className)}>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10"><Video className="h-6 w-6" aria-hidden="true" /></span>
        <div className="space-y-1">
          <p className="text-sm font-semibold">Video on {label}</p>
          <p className="mx-auto max-w-sm text-xs text-white/70">This video link has no compatible public player. The owner may have disabled embedding, or the content may require sign-in.</p>
        </div>
        <a href={resolvedVideo.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-neutral-900 hover:bg-white/90">
          Open original video <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>
    )
  }

  if (mode === 'file') {
    return (
      <div className={cn('w-full min-w-0 overflow-hidden rounded-xl bg-black', className)}>
        {!failed ? (
          <video src={resolvedVideo.url} poster={thumb || undefined} controls playsInline preload="metadata" className="mx-auto block max-h-[78svh] w-full bg-black object-contain" onError={() => setFailed(true)}>
            Your browser cannot play this video. <a href={resolvedVideo.url}>Open the original file.</a>
          </video>
        ) : (
          <div className="flex aspect-video flex-col items-center justify-center gap-3 p-5 text-center text-white" role="alert">
            <AlertCircle className="h-7 w-7 text-white/70" aria-hidden="true" />
            <p className="text-sm">This video file cannot be played by this browser.</p>
            <a href={resolvedVideo.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black">Open original file <ExternalLink className="h-4 w-4" /></a>
          </div>
        )}
      </div>
    )
  }

  if (failed || (isProviderResolver && resolverStatus === 'failed')) {
    return (
      <div className={cn('flex aspect-video w-full flex-col items-center justify-center gap-2.5 rounded-xl bg-black/90 p-5 text-center', className)} role="alert">
        <AlertCircle className="h-7 w-7 text-white/70" aria-hidden="true" />
        <p className="max-w-xs text-sm text-white/75">{isProviderResolver ? `${label} did not return an embeddable player for this URL. The post may be private, unavailable, or not eligible for public embedding.` : 'The embedded video could not be loaded.'}</p>
        <a href={resolvedVideo.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-white underline underline-offset-4">Open original video on {label} <ExternalLink className="h-3 w-3" aria-hidden="true" /></a>
      </div>
    )
  }

  if (!loaded || !isActive) {
    return (
      <button type="button" onClick={() => { setParentHost(window.location.hostname); claimVideoPlayback(playbackId); setLoaded(true) }} style={frameStyle}
        className={cn('group relative mx-auto block max-w-full overflow-hidden rounded-xl bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
        aria-label={`Play video on ${label}`}>
        {thumb && failedThumbnailUrl !== thumb ? (
          <img src={thumb} alt="" className="absolute inset-0 h-full w-full object-contain opacity-90 transition group-hover:opacity-100" loading="lazy" onError={() => setFailedThumbnailUrl(thumb)} />
        ) : <span className="absolute inset-0 bg-gradient-to-br from-violet-950 via-neutral-950 to-black" aria-hidden="true" />}
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-neutral-900 shadow-xl transition-transform group-hover:scale-110"><Play className="ml-1 h-6 w-6" fill="currentColor" aria-hidden="true" /></span>
        </span>
        <span className={cn('absolute bottom-2 left-2 rounded-md bg-black/75 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide', tint)}>{label}</span>
      </button>
    )
  }

  if (isProviderResolver && resolverStatus !== 'success' && resolverStatus !== 'failed') {
    return (
      <div style={frameStyle} className={cn('mx-auto flex max-w-full items-center justify-center gap-2 rounded-xl bg-neutral-950 text-sm text-white/80', className)} role="status" aria-live="polite">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        Preparing {label} player…
      </div>
    )
  }

  // Once Facebook oEmbed succeeds, use its canonical iframe URL. If the public
  // oEmbed endpoint is unavailable, fall back to the official plugin URL built
  // by the resolver (never to arbitrary embed HTML supplied by a user).
  if (resolvedVideo.provider === 'instagram') {
    const instagramPermalink = resolvedEmbedUrl || resolvedVideo.url
    return (
      <div className={cn('mx-auto w-full min-w-0 max-w-[658px] overflow-hidden rounded-xl bg-black p-2', className)}>
        <div ref={instagramEmbedRef} className="mx-auto w-full min-w-0 max-w-[658px]">
          <blockquote
            className="instagram-media"
            data-instgrm-permalink={instagramPermalink}
            data-instgrm-version="14"
            style={{
              background: '#fff',
              border: 0,
              borderRadius: '3px',
              boxShadow: '0 0 1px 0 rgba(0,0,0,0.5), 0 1px 10px 0 rgba(0,0,0,0.15)',
              margin: '0 auto',
              maxWidth: '658px',
              minWidth: 0,
              padding: 0,
              width: '100%',
            }}
          >
            <a href={instagramPermalink} target="_blank" rel="noopener noreferrer">View this post on Instagram</a>
          </blockquote>
        </div>
        <a href={resolvedVideo.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex text-xs font-semibold text-white/70 underline underline-offset-4">
          Open original video on Instagram
        </a>
      </div>
    )
  }
  if (resolvedVideo.provider === 'x') {
    return (
      <div
        className={cn(
          className,
          xFullscreen
            ? 'fixed inset-0 z-[10000] flex h-[100dvh] w-screen max-w-none flex-col justify-center overflow-y-auto rounded-none bg-black p-3'
            : 'relative mx-auto w-full min-w-0 max-w-[550px] rounded-xl bg-black p-2',
        )}
      >
        <div ref={xEmbedRef} className={cn('w-full min-w-0', xFullscreen && 'mx-auto max-h-full max-w-[900px] overflow-auto')}>
          <blockquote className="twitter-tweet" data-theme="dark" data-dnt="true" data-conversation="none" data-media-max-width="550">
            <a href={resolvedVideo.url}>View this video on X</a>
          </blockquote>
        </div>
        <button
          type="button"
          onClick={() => void toggleXFullscreen()}
          aria-label={xFullscreen ? 'Exit expanded video' : 'Expand video'}
          title={xFullscreen ? 'Exit expanded view' : 'Expand video'}
          className="absolute right-3 top-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/75 text-white ring-1 ring-white/25 hover:bg-black"
        >
          {xFullscreen ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
        </button>
        <a href={resolvedVideo.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex text-xs font-semibold text-white/70 underline underline-offset-4">
          Open original video on X
        </a>
      </div>
    )
  }

  if (!source) {
    return (
      <div style={frameStyle} className={cn('mx-auto flex max-w-full flex-col items-center justify-center gap-2 rounded-xl bg-neutral-950 p-5 text-center text-white', className)} role="alert">
        <AlertCircle className="h-7 w-7 text-white/70" />
        <p className="text-sm">This platform did not provide an inline player for this link.</p>
        <a href={resolvedVideo.url} target="_blank" rel="noopener noreferrer" className="text-xs underline">Open original video</a>
      </div>
    )
  }

  return (
    <div className={cn('relative mx-auto min-w-0 max-w-full overflow-hidden rounded-xl bg-black', className)} style={frameStyle}>
      <iframe key={`${resolvedVideo.provider}:${resolvedVideo.videoId}:${source}`} src={source} title={`Video on ${label}`} className="absolute inset-0 block h-full w-full border-0" allow="autoplay; accelerometer; clipboard-write; encrypted-media; picture-in-picture; fullscreen; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading="lazy" onError={() => setFailed(true)} />
      <a href={resolvedVideo.url} target="_blank" rel="noopener noreferrer" aria-label={`Open original video on ${label}`} title={`Open original video on ${label}`} className="absolute right-2 top-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/20 hover:bg-black/85"><ExternalLink className="h-4 w-4" aria-hidden="true" /></a>
    </div>
  )
}
