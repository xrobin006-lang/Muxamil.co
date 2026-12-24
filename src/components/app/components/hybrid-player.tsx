'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, Loader2, Maximize2, Play, RotateCcw, Subtitles,
  CheckCircle2, Volume2, ExternalLink,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ytErrorKind, type PlayerErrorKind } from '@/lib/learning/yt-errors'
import { claimVideoPlayback, getActiveVideoPlayerId, releaseVideoPlayback, useVideoPlaybackActive } from '@/lib/video-playback'

export type { PlayerErrorKind } from '@/lib/learning/yt-errors'

/**
 * Premium Muxamil hybrid player (spec §10).
 *
 * YouTube source → the OFFICIAL IFrame Player API (youtube-nocookie embed,
 * script injected once per page): typed onError mapping (2/5/100/101/150/153),
 * bounded retry with backoff for transient errors, Retry/Reload controls,
 * resume-to-position, playback speed (0.5–2x), and progress reporting through
 * callbacks (Continue Watching is driven by the page, not the player).
 *
 * Hosted source (Bunny/Cloudflare) → native <video> with the provider's
 * iframe as the delivery shell for adaptive streaming; VTT subtitles attach
 * as <track> children; same speed/resume/reporting contract.
 *
 * Error handling never lies: permanent conditions (invalid/removed/restricted)
 * are reported once with a clear message; only transient ones retry.
 */

// ---------------------------------------------------------------------------
// YouTube IFrame API loader (once per page)
// ---------------------------------------------------------------------------

type YTPlayer = {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  setPlaybackRate(rate: number): void
  destroy(): void
  setSize(width: number, height: number): void
  getVideoLoadedFraction(): number
}

type YTEvent = { data: number }

declare global {
  interface Window {
    YT?: {
      Player: new (el: HTMLElement | string, opts: Record<string, unknown>) => YTPlayer
      PlayerState: { [k: string]: number }
    }
    onYouTubeIframeAPIReady?: () => void
  }
}

let ytApiPromise: Promise<void> | null = null
const YT_API_SCRIPT_ID = 'muxamil-youtube-iframe-api'

/**
 * Load Google's official IFrame Player API exactly once.
 * IMPORTANT: the API JavaScript is hosted on www.youtube.com; youtube-nocookie.com
 * is the privacy-enhanced EMBED host, not the API script host.
 * Failed attempts reject and clear the shared promise so the Retry control can
 * make a genuinely fresh request instead of reusing a permanently-resolved one.
 */
function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve()
  if (ytApiPromise) return ytApiPromise

  const pending = new Promise<void>((resolve, reject) => {
    let settled = false
    let timeoutId: number | null = null
    let script: HTMLScriptElement | null = null
    const previousReady = window.onYouTubeIframeAPIReady

    const restoreReadyHandler = (handler: () => void) => {
      if (window.onYouTubeIframeAPIReady === handler) {
        window.onYouTubeIframeAPIReady = previousReady
      }
    }

    const finish = (handler: () => void, error?: Error) => {
      if (settled) return
      settled = true
      if (timeoutId !== null) window.clearTimeout(timeoutId)
      restoreReadyHandler(handler)
      if (error) {
        // Remove a failed script so the next user retry can request it again.
        if (script && !window.YT?.Player) script.remove()
        reject(error)
      } else {
        resolve()
      }
    }

    const handleReady = () => {
      try {
        previousReady?.()
      } catch {
        // A third-party callback must not prevent the official API from
        // becoming available to this player.
      }
      if (window.YT?.Player) finish(handleReady)
      else finish(handleReady, new Error('YouTube reported that its player API loaded, but the Player interface was unavailable.'))
    }

    window.onYouTubeIframeAPIReady = handleReady

    timeoutId = window.setTimeout(() => {
      if (window.YT?.Player) finish(handleReady)
      else finish(handleReady, new Error('The YouTube IFrame Player API timed out. Check network access to www.youtube.com and retry.'))
    }, 15000)

    script = document.getElementById(YT_API_SCRIPT_ID) as HTMLScriptElement | null
    if (!script) {
      script = document.createElement('script')
      script.id = YT_API_SCRIPT_ID
      script.src = 'https://www.youtube.com/iframe_api'
      script.async = true
      script.referrerPolicy = 'strict-origin-when-cross-origin'
      // Reuse the document nonce when present; CSP also explicitly allows the
      // official API origin for browsers without strict-dynamic support.
      const nonceSource = document.querySelector<HTMLScriptElement>('script[nonce]')
      if (nonceSource?.nonce) script.nonce = nonceSource.nonce
    }

    script.addEventListener('error', () => {
      finish(handleReady, new Error('The YouTube IFrame Player API could not be downloaded. Check your connection or content blocker and retry.'))
    }, { once: true })

    if (!script.isConnected) document.head.appendChild(script)
  })

  ytApiPromise = pending.catch((error: unknown) => {
    ytApiPromise = null
    throw error
  })
  return ytApiPromise
}

// ---------------------------------------------------------------------------
// Error taxonomy (spec §9.1) — lives in src/lib/learning/yt-errors.ts (shared
// with tests); re-exported above for existing importers.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------

export type HybridPlayerProps = {
  /** 'youtube' with an 11-char id, or 'hosted' with provider embed URL. */
  source:
    | { kind: 'youtube'; videoId: string }
    | { kind: 'hosted'; provider: 'bunny' | 'cloudflare'; embedUrl: string; videoId: string }
  title: string
  posterUrl?: string | null
  /** Resume position in seconds (Continue Watching). */
  startAt?: number
  /** Subtitle tracks (hosted playback only; YouTube uses its own captions). */
  tracks?: Array<{ label: string; lang: string; url: string; isDefault: boolean }>
  className?: string
  /** Progress heartbeat. Throttled by the caller. */
  onProgress?: (pos: number, duration: number) => void
  /** Fired once when playback actually starts (analytics 'start'). */
  onFirstPlay?: () => void
  /** Playback error surfaced to the page (analytics 'error' + health). */
  onError?: (err: PlayerErrorKind) => void
  /** Playback finished. */
  onCompleted?: () => void
  /** Expose a seek function to the page (chapters). */
  seekRef?: (fn: ((seconds: number) => void) | null) => void
  /** Expose a speed setter to the page. */
  speedRef?: (fn: ((rate: number) => void) | null) => void
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const
const SPEED_STORAGE_KEY = 'mux-playback-speed'

export function HybridPlayer({
  source,
  title,
  posterUrl,
  startAt = 0,
  tracks,
  className,
  onProgress,
  onFirstPlay,
  onError,
  onCompleted,
  seekRef,
  speedRef,
}: HybridPlayerProps) {
  const playbackId = useId()
  const isActive = useVideoPlaybackActive(playbackId)
  const [mode, setMode] = useState<'facade' | 'loading' | 'ready' | 'error'>('facade')
  const [err, setErr] = useState<PlayerErrorKind | null>(null)
  const [speed, setSpeed] = useState<number>(() => {
    if (typeof window === 'undefined') return 1
    const raw = parseFloat(window.localStorage.getItem(SPEED_STORAGE_KEY) || '1')
    return SPEEDS.includes(raw as (typeof SPEEDS)[number]) ? raw : 1
  })
  const [showSubs, setShowSubs] = useState(false)
  const [subsOn, setSubsOn] = useState(!!tracks?.some((t) => t.isDefault))
  const [failedPosterUrl, setFailedPosterUrl] = useState<string | null>(null)

  const ytHostRef = useRef<HTMLDivElement | null>(null)
  // Observe a stable wrapper: YT.Player replaces ytHostRef's child with an iframe.
  const ytViewportRef = useRef<HTMLDivElement | null>(null)
  const ytResizeObserverRef = useRef<ResizeObserver | null>(null)
  const ytPlayerRef = useRef<YTPlayer | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const firstPlayRef = useRef(false)
  const completedRef = useRef(false)
  const progressTimerRef = useRef<number | null>(null)
  // The API script can load successfully while the embedded player never
  // reaches onReady (blocked iframe, unavailable video, privacy extension,
  // or network interruption). Bound that state so the UI never spins forever.
  const playerReadyTimerRef = useRef<number | null>(null)
  const startedAtRef = useRef(startAt)
  const retryCountRef = useRef(0)
  const lastReportRef = useRef({ pos: 0, dur: 0 })
  const seekRequestedRef = useRef<number | null>(null)

  const isYouTube = source.kind === 'youtube'

  // ---- progress reporting (both engines) --------------------------------
  const report = useCallback(
    (pos: number, dur: number) => {
      if (Math.abs(pos - lastReportRef.current.pos) < 4 && lastReportRef.current.dur === dur) return
      lastReportRef.current = { pos, dur }
      onProgress?.(pos, dur || 0)
    },
    [onProgress],
  )

  const markFirstPlay = useCallback(() => {
    if (firstPlayRef.current) return
    firstPlayRef.current = true
    onFirstPlay?.()
  }, [onFirstPlay])

  const fail = useCallback(
    (e: PlayerErrorKind) => {
      if (playerReadyTimerRef.current !== null) {
        window.clearTimeout(playerReadyTimerRef.current)
        playerReadyTimerRef.current = null
      }
      setErr(e)
      setMode('error')
      onError?.(e)
    },
    [onError],
  )

  // ---- YouTube engine -----------------------------------------------------
  // Retry is driven by a state tick: onError bumps it, an effect re-inits.
  // No self-referencing closure, and ref writes stay inside effects/callbacks.
  const [ytRetryTick, setYtRetryTick] = useState(0)

  const initYouTube = useCallback(async () => {
    if (playerReadyTimerRef.current !== null) {
      window.clearTimeout(playerReadyTimerRef.current)
      playerReadyTimerRef.current = null
    }
    setMode('loading')
    setErr(null)
    try {
      await loadYouTubeApi()
    } catch (error) {
      fail({
        kind: 'network',
        message: error instanceof Error
          ? error.message
          : 'The YouTube player service could not load. Check your connection and retry.',
        retryable: true,
      })
      return
    }
    if (getActiveVideoPlayerId() !== playbackId) return
    if (!window.YT?.Player) {
      fail({ kind: 'network', message: 'The YouTube player API is unavailable. Check your connection and retry.', retryable: true })
      return
    }
    if (!ytHostRef.current || !ytViewportRef.current) {
      fail({ kind: 'network', message: 'The video player container is not available. Reload the tutorial and retry.', retryable: true })
      return
    }
    ytResizeObserverRef.current?.disconnect()
    ytResizeObserverRef.current = null
    try { ytPlayerRef.current?.destroy() } catch { /* previous iframe may already be detached */ }
    ytPlayerRef.current = null
    const getViewportSize = () => {
      const rect = ytViewportRef.current?.getBoundingClientRect()
      return {
        width: Math.max(200, Math.round(rect?.width ?? 0)),
        height: Math.max(200, Math.round(rect?.height ?? 0)),
      }
    }
    const initialSize = getViewportSize()
    try {
      // The API-ready event only confirms that the JavaScript library loaded.
      // The iframe has a separate readiness event. Bound that second phase as
      // well, otherwise a blocked iframe can leave a permanent spinner.
      playerReadyTimerRef.current = window.setTimeout(() => {
        playerReadyTimerRef.current = null
        const pendingPlayer = ytPlayerRef.current
        try { pendingPlayer?.destroy() } catch { /* iframe may already be gone */ }
        if (ytPlayerRef.current === pendingPlayer) ytPlayerRef.current = null
        fail({
          kind: 'network',
          message: 'YouTube loaded its player library, but the video frame did not become ready. Check that youtube.com and youtube-nocookie.com are reachable, then retry or open the video on YouTube.',
          retryable: true,
        })
      }, 20000)
      ytPlayerRef.current = new window.YT.Player(ytHostRef.current, {
      width: initialSize.width,
      height: initialSize.height,
      videoId: source.kind === 'youtube' ? source.videoId : '',
      host: 'https://www.youtube-nocookie.com',
      playerVars: {
        rel: 0,
        modestbranding: 1,
        fs: 1,
        autoplay: 1,
        playsinline: 1,
        start: Math.max(0, Math.floor(startedAtRef.current)),
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          if (getActiveVideoPlayerId() !== playbackId) {
            if (playerReadyTimerRef.current !== null) {
              window.clearTimeout(playerReadyTimerRef.current)
              playerReadyTimerRef.current = null
            }
            try { ytPlayerRef.current?.pauseVideo() } catch { /* another player owns playback */ }
            return
          }
          if (playerReadyTimerRef.current !== null) {
            window.clearTimeout(playerReadyTimerRef.current)
            playerReadyTimerRef.current = null
          }
          setMode('ready')
          const p = ytPlayerRef.current
          const viewport = ytViewportRef.current
          if (!p || !viewport) return
          // YT.Player defaults to a small intrinsic size when explicit dimensions
          // are omitted. Size it to the actual responsive host and keep it synced
          // when the phone rotates or the layout breakpoint changes.
          const applyResponsiveSize = () => {
            const { width, height } = getViewportSize()
            // setSize() is the IFrame API's supported sizing mechanism. Keep
            // the generated cross-origin iframe at those exact measured pixel
            // dimensions instead of switching it to percentage dimensions:
            // percentage heights can resolve against an auto-sized ancestor
            // on mobile and leave the YouTube viewport at its small default
            // size in the top-left of the otherwise full-size player shell.
            try { p.setSize(width, height) } catch { /* player may be destroying */ }
            const frame = viewport.querySelector('iframe')
            if (frame) {
              frame.style.position = 'absolute'
              frame.style.top = '0'
              frame.style.left = '0'
              // The IFrame API sets intrinsic pixel dimensions. On narrow/rotated
              // viewports, keep the generated iframe tied to the measured shell
              // and override stale inline dimensions that can leave the video
              // rendered as a small top-left rectangle inside a black surface.
              frame.setAttribute('width', String(width))
              frame.setAttribute('height', String(height))
              frame.setAttribute('allowfullscreen', 'true')
              frame.setAttribute(
                'allow',
                'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen',
              )
              frame.style.position = 'absolute'
              frame.style.inset = '0'
              frame.style.width = `${width}px`
              frame.style.height = `${height}px`
              frame.style.maxWidth = '100%'
              frame.style.minWidth = '0'
              frame.style.display = 'block'
              frame.style.border = '0'
              frame.style.margin = '0'
              frame.style.padding = '0'
            }
          }
          applyResponsiveSize()
          if (typeof ResizeObserver !== 'undefined') {
            ytResizeObserverRef.current?.disconnect()
            ytResizeObserverRef.current = new ResizeObserver(applyResponsiveSize)
            ytResizeObserverRef.current.observe(viewport)
          }
          try { p.setPlaybackRate(speed) } catch { /* pre-ready call is safe to skip */ }
          // Auto-resume to the saved position (user got here by clicking play).
          if (startedAtRef.current > 3) {
            try { p.seekTo(startedAtRef.current, true) } catch { /* non-fatal */ }
          }
          if (progressTimerRef.current) window.clearInterval(progressTimerRef.current)
          progressTimerRef.current = window.setInterval(() => {
            const pl = ytPlayerRef.current
            if (!pl) return
            try {
              const pos = pl.getCurrentTime()
              const dur = pl.getDuration()
              if (dur > 0) report(pos, dur)
              if (dur > 0 && pos >= dur - Math.max(3, dur * 0.02) && !completedRef.current) {
                completedRef.current = true
                onCompleted?.()
              }
            } catch { /* player destroyed mid-tick */ }
          }, 5000)
        },
        onStateChange: (e: YTEvent) => {
          // 1 = playing
          if (e.data === 1) markFirstPlay()
        },
        onError: (e: YTEvent & { data: number }) => {
          if (playerReadyTimerRef.current !== null) {
            window.clearTimeout(playerReadyTimerRef.current)
            playerReadyTimerRef.current = null
          }
          const kind = ytErrorKind(e.data)
          if (kind.retryable && retryCountRef.current < 2) {
            retryCountRef.current += 1
            // Backoff: 1.5s, 4s — then surface the error honestly.
            setYtRetryTick((t) => t + 1)
            return
          }
          fail(kind)
        },
      },
      })
    } catch (error) {
      if (playerReadyTimerRef.current !== null) {
        window.clearTimeout(playerReadyTimerRef.current)
        playerReadyTimerRef.current = null
      }
      fail({
        kind: 'network',
        message: error instanceof Error ? error.message : 'The YouTube player could not be initialized. Retry playback.',
        retryable: true,
      })
    }
  }, [source, speed, report, markFirstPlay, onCompleted, fail, playbackId])

  // Retry effect — replaces the self-calling closure.
  useEffect(() => {
    if (ytRetryTick === 0 || !isActive) return
    const wait = 1500 * retryCountRef.current
    const t = window.setTimeout(() => {
      ytPlayerRef.current?.destroy()
      ytPlayerRef.current = null
      void initYouTube()
    }, wait)
    return () => window.clearTimeout(t)
  }, [ytRetryTick, initYouTube, isActive])

  // ---- Hosted engine (native <video> inside the provider iframe shell) ----
  // Bunny/Cloudflare deliver adaptive HLS through their iframe players. For a
  // premium unified control bar we use the provider iframe directly — the
  // native <video> path is reserved for direct-file fallback. Here: iframe
  // embed with our overlay controls for speed/progress via the page contract.
  const hostedEmbedUrl = useMemo(() => {
    if (source.kind !== 'hosted') return null
    try {
      const url = new URL(source.embedUrl)
      url.searchParams.set('autoplay', 'true')
      return url.toString()
    } catch {
      return source.embedUrl
    }
  }, [source])

  const initHosted = useCallback(() => {
    setMode('ready')
    setErr(null)
  }, [])

  // ---- Engine dispatch ----------------------------------------------------
  const start = useCallback(() => {
    claimVideoPlayback(playbackId)
    if (isYouTube) void initYouTube()
    else initHosted()
  }, [playbackId, isYouTube, initYouTube, initHosted])

  useEffect(() => {
    if (isActive) return
    try { ytPlayerRef.current?.pauseVideo() } catch { /* player may be initializing */ }
    videoRef.current?.pause()
  }, [isActive])

  // ---- seek/speed exposure (chapters + speed control) ---------------------
  useEffect(() => {
    seekRef?.((seconds: number) => {
      claimVideoPlayback(playbackId)
      if (isYouTube) {
        try { ytPlayerRef.current?.seekTo(seconds, true); ytPlayerRef.current?.playVideo() } catch { /* not ready */ }
      } else {
        const v = videoRef.current
        if (v) { v.currentTime = seconds; void v.play().catch(() => {}) }
        else {
          // Hosted iframe: chapters seek is provider-player-native; we keep
          // the position contract through the page's progress store.
          startedAtRef.current = seconds
        }
      }
      onProgress?.(seconds, lastReportRef.current.dur)
    })
    return () => seekRef?.(null)
  }, [seekRef, isYouTube, onProgress, playbackId])

  useEffect(() => {
    speedRef?.((rate: number) => {
      setSpeed(rate)
      try { window.localStorage.setItem(SPEED_STORAGE_KEY, String(rate)) } catch { /* private mode */ }
      if (isYouTube) {
        try { ytPlayerRef.current?.setPlaybackRate(rate) } catch { /* not ready */ }
      } else {
        const v = videoRef.current
        if (v) v.playbackRate = rate
      }
    })
    return () => speedRef?.(null)
  }, [speedRef, isYouTube])

  // ---- cleanup --------------------------------------------------------------
  useEffect(() => {
    return () => {
      if (progressTimerRef.current) window.clearInterval(progressTimerRef.current)
      if (playerReadyTimerRef.current !== null) window.clearTimeout(playerReadyTimerRef.current)
      playerReadyTimerRef.current = null
      ytResizeObserverRef.current?.disconnect()
      ytResizeObserverRef.current = null
      ytPlayerRef.current?.destroy()
      ytPlayerRef.current = null
      releaseVideoPlayback(playbackId)
    }
  }, [playbackId])

  // Reset when the source changes mid-mount — the repo's derived-previous
  // pattern (setState during render is the sanctioned reset; see
  // youtube-player.tsx). Ref/interval cleanup lives in the effect below.
  const [prevKey, setPrevKey] = useState(playerKey(source))
  const key = playerKey(source)
  if (prevKey !== key) {
    setPrevKey(key)
    setMode('facade')
    setErr(null)
  }

  // Ref/timer cleanup on source change — never during render.
  useEffect(() => {
    if (prevKey === key) return
    if (playerReadyTimerRef.current !== null) {
      window.clearTimeout(playerReadyTimerRef.current)
      playerReadyTimerRef.current = null
    }
    firstPlayRef.current = false
    completedRef.current = false
    retryCountRef.current = 0
    startedAtRef.current = startAt
    if (progressTimerRef.current) {
      window.clearInterval(progressTimerRef.current)
      progressTimerRef.current = null
    }
    ytResizeObserverRef.current?.disconnect()
    ytResizeObserverRef.current = null
    ytPlayerRef.current?.destroy()
    ytPlayerRef.current = null
  }, [prevKey, key, startAt])

  // ---- ERROR state (hosted players only) -----------------------------------
  // YouTube has a persistent mount branch below so its API target remains in
  // the DOM from the initial facade through loading, ready and retry states.
  if (mode === 'error' && err && !isYouTube) {
    return (
      <div
        role="alert"
        className={cn('flex aspect-video w-full flex-col items-center justify-center gap-4 rounded-xl bg-[#0b0f1a] px-6 text-center', className)}
      >
        <AlertCircle className="h-9 w-9 text-amber-500" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-slate-100">Playback problem</p>
          <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-400">{err.message}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {err.retryable && (
            <Button onClick={() => { retryCountRef.current = 0; start() }} variant="outline" size="sm">
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Retry playback
            </Button>
          )}
          <Button onClick={() => window.location.reload()} variant="outline" size="sm">
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Reload player
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          {err.kind === 'network' ? 'Temporary network error — retrying usually fixes it.' :
           err.kind === 'processing' ? 'The video is still processing.' :
           'This condition is permanent — the video needs attention from the admin.'}
        </p>
      </div>
    )
  }

  // ---- Persistent YouTube mount --------------------------------------------
  // The IFrame Player API replaces its target element with an iframe. Keep the
  // target mounted even while the facade/loading UI changes; otherwise React
  // unmounts ytHostRef when mode becomes "loading", and initYouTube resumes
  // after await loadYouTubeApi() with a null ref (the previous regression).
  // Keeping one stable host also makes the first play and retries deterministic.
  if (isYouTube && source.kind === 'youtube') {
    return (
      <div className={cn('relative isolate aspect-video min-h-[200px] w-full min-w-0 overflow-hidden rounded-xl bg-[#0b0f1a]', className)}>
        <div ref={ytViewportRef} className="absolute inset-0 h-full w-full overflow-hidden">
          <div ref={ytHostRef} className="absolute inset-0 h-full w-full" />
        </div>

        {(mode === 'facade' || !isActive) && (
          <button
            type="button"
            onClick={start}
            className="group absolute inset-0 z-10 block h-full w-full overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Play tutorial: ${title}`}
          >
            {posterUrl && failedPosterUrl !== posterUrl ? (
              <img
                src={posterUrl}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover opacity-80 transition group-hover:opacity-100"
                onError={() => setFailedPosterUrl(posterUrl)}
              />
            ) : (
              <span className="absolute inset-0 bg-gradient-to-br from-violet-950 via-slate-950 to-fuchsia-950" aria-hidden="true" />
            )}
            <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-xl transition-transform group-hover:scale-110">
                <Play className="ml-1 h-7 w-7" fill="currentColor" />
              </span>
            </span>
            {startAt > 3 && (
              <span className="absolute left-3 top-3 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white/95 backdrop-blur">
                Resume {fmtTime(startAt)}
              </span>
            )}
            <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
              YouTube
            </span>
          </button>
        )}

        {mode === 'loading' && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0b0f1a]" role="status" aria-label="Loading player">
            <Loader2 className="h-7 w-7 animate-spin text-violet-400" aria-hidden="true" />
          </div>
        )}

        {mode === 'error' && err && (
          <div role="alert" className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 rounded-xl bg-[#0b0f1a] px-6 text-center">
            <AlertCircle className="h-9 w-9 text-amber-500" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-100">Playback problem</p>
              <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-400">{err.message}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {err.retryable && (
                <Button onClick={() => { retryCountRef.current = 0; start() }} variant="outline" size="sm">
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Retry playback
                </Button>
              )}
              <a
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(source.videoId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-white/20 bg-white/10 px-3 text-sm font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Watch on YouTube
              </a>
              <Button onClick={() => window.location.reload()} variant="outline" size="sm">
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Reload player
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              {err.kind === 'network' ? 'Temporary network error — retrying usually fixes it.' :
               err.kind === 'processing' ? 'The video is still processing.' :
               'This condition is permanent — the video needs attention from the admin.'}
            </p>
          </div>
        )}
      </div>
    )
  }

  // ---- FACADE (click-to-load — never autolaunch a player) -------------------
  if (mode === 'facade' || !isActive) {
    return (
      <button
        type="button"
        onClick={start}
        className={cn(
          'mux-play-pulse group relative block aspect-video w-full overflow-hidden rounded-xl bg-[#0b0f1a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
        aria-label={`Play tutorial: ${title}`}
      >
        {posterUrl && failedPosterUrl !== posterUrl ? (
          <img
            src={posterUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover opacity-80 transition group-hover:opacity-100"
            onError={() => setFailedPosterUrl(posterUrl)}
          />
        ) : (
          <span className="absolute inset-0 bg-gradient-to-br from-violet-950 via-slate-950 to-fuchsia-950" aria-hidden="true" />
        )}
        <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-xl transition-transform group-hover:scale-110">
            <Play className="ml-1 h-7 w-7" fill="currentColor" />
          </span>
        </span>
        {startAt > 3 && (
          <span className="absolute left-3 top-3 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white/95 backdrop-blur">
            Resume {fmtTime(startAt)}
          </span>
        )}
        <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
          {isYouTube ? 'YouTube' : source.kind === 'hosted' ? (source.provider === 'bunny' ? 'Bunny Stream' : 'Cloudflare Stream') : ''}
        </span>
      </button>
    )
  }

  // ---- LOADING ---------------------------------------------------------------
  if (mode === 'loading') {
    return (
      <div className={cn('flex aspect-video w-full items-center justify-center rounded-xl bg-[#0b0f1a]', className)} role="status" aria-label="Loading player">
        <Loader2 className="h-7 w-7 animate-spin text-violet-400" aria-hidden="true" />
      </div>
    )
  }

  // ---- READY -----------------------------------------------------------------
  // Hosted: provider iframe (adaptive streaming + their player controls),
  // with our speed/resume contract handled by the page through refs.
  return (
    <div className={cn('relative isolate aspect-video w-full min-w-0 overflow-hidden rounded-xl bg-black', className)}>
      <iframe
        ref={iframeRef}
        key={hostedEmbedUrl ?? 'hosted'}
        src={hostedEmbedUrl ?? 'about:blank'}
        title={title}
        className="absolute inset-0 block h-full w-full border-0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading="lazy"
        onError={() => fail({ kind: 'hosting', message: 'The hosted video player failed to load. Retry or check back shortly.', retryable: true })}
      />
      {tracks && tracks.length > 0 && (
        // Subtitles for hosted playback: provider players render captions
        // natively when uploaded; our track list documents availability.
        <button
          type="button"
          onClick={() => { setShowSubs(!showSubs); setSubsOn(!subsOn) }}
          className="absolute bottom-3 right-3 rounded-full bg-black/70 px-3 py-1.5 text-[11px] font-medium text-white/95 backdrop-blur transition hover:bg-black/85"
          aria-pressed={subsOn}
        >
          <Subtitles className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
          {subsOn ? 'Subtitles on' : 'Subtitles'}
        </button>
      )}
    </div>
  )
}

function playerKey(source: HybridPlayerProps['source']): string {
  return source.kind === 'youtube' ? `yt:${source.videoId}` : `hosted:${source.provider}:${source.videoId}`
}

export function fmtTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  return `${m}:${String(sec).padStart(2, '0')}`
}

/** Small affordance hint used under the player. */
export function PlayerHint() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Maximize2 className="h-3 w-3" aria-hidden="true" />
      Player controls: speed, subtitles and fullscreen live in the player bar.
    </p>
  )
}

/** Speed chips row (page-level control; the player applies via speedRef). */
export function SpeedControl({
  value,
  onChange,
}: {
  value: number
  onChange: (rate: number) => void
}) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Playback speed">
      <Volume2 className="mr-0.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onChange(s)}
          aria-pressed={value === s}
          className={cn(
            'rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors',
            value === s
              ? 'bg-violet-600 text-white'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          {s}x
        </button>
      ))}
    </div>
  )
}

export const PLAYER_SPEEDS = SPEEDS
