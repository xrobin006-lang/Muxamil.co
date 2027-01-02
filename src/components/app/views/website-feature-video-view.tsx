'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Bookmark, CheckCircle2, ChevronLeft, ChevronRight, ChevronDown,
  Clock3, ExternalLink, HelpCircle, Home, ListVideo, Loader2, MessageCircle,
  NotebookPen, RefreshCw, RotateCcw, Star, ThumbsUp,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '../components/empty-state'
import { TutorialRow } from '../components/tutorial-row'
import {
  HybridPlayer, SpeedControl, PLAYER_SPEEDS, fmtTime,
  type PlayerErrorKind,
} from '../components/hybrid-player'
import { apiGet, apiJson } from '@/lib/api-client'
import { useAppStore } from '@/stores/app-store'
import { cn } from '@/lib/utils'
import type { WfVideoDTO, SocialVideoEmbedDTO } from '@/lib/types'
import { SocialVideoEmbed } from '../components/social-video-embed'
import { parseSocialVideo } from '@/lib/social-video'
import { FormattedText } from '../components/formatted-text'

/**
 * Tutorial watching page (spec §7) — the premium viewing experience.
 *
 * Top: back. Player (loads ONLY after the user presses play — never in the
 * library). Below: title/meta → written content → collapsible chapters
 * (click = seek) → feedback → prev/next → related (compact rows, not a grid).
 * Continue Watching saves: periodic (player heartbeat), pause, visibility
 * change, navigation. Playback speed persists via localStorage.
 */

type WatchResponse = { video: WfVideoDTO }
type ProgressResponse = {
  progress?: { positionSeconds: number; durationSeconds: number; completionPct: number; completed: boolean } | null
}

const SAVE_DEBOUNCE_MS = 12_000 // periodic save cadence

export default function WebsiteFeatureVideoView({ slug }: { slug: string }) {
  const navigate = useAppStore((s) => s.navigate)
  const user = useAppStore((s) => s.user)
  const [video, setVideo] = useState<WfVideoDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  // Learning state (cross-device via the API; anonymous gets none).
  const [resumeAt, setResumeAt] = useState(0)
  const [saved, setSaved] = useState(false)
  const [savedChecked, setSavedChecked] = useState(false)
  const [chaptersOpen, setChaptersOpen] = useState(false)
  const [feedbackGiven, setFeedbackGiven] = useState<'yes' | 'partial' | 'help' | null>(null)
  const [feedbackMsg, setFeedbackMsg] = useState('')
  const [feedbackSending, setFeedbackSending] = useState(false)
  const [feedbackSent, setFeedbackSent] = useState(false)

  const seekFnRef = useRef<((s: number) => void) | null>(null)
  const speedFnRef = useRef<((r: number) => void) | null>(null)
  const lastPosRef = useRef({ pos: 0, dur: 0 })
  const saveTimerRef = useRef<number | null>(null)
  const reportedErrorRef = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const res = await apiGet<WatchResponse>(`/api/website-features/${slug}`)
      setVideo(res.video)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [slug])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [slug])

  // Saved speed preference — lazy initializer (SSR-safe), never an effect.
  const [speed, setSpeed] = useState<number>(() => {
    if (typeof window === 'undefined') return 1
    try {
      const raw = parseFloat(window.localStorage.getItem('mux-playback-speed') || '1')
      return PLAYER_SPEEDS.includes(raw as (typeof PLAYER_SPEEDS)[number]) ? raw : 1
    } catch {
      return 1
    }
  })

  // Load the user's progress + bookmark for this tutorial.
  useEffect(() => {
    if (!user || !video) return
    let cancelled = false
    void (async () => {
      try {
        const [prog, bm] = await Promise.all([
          apiGet<ProgressResponse>(`/api/learning/progress?videoSlug=${encodeURIComponent(slug)}`),
          apiGet<{ bookmarks: Array<{ videoSlug: string }> }>('/api/learning/bookmarks'),
        ])
        if (cancelled) return
        if (prog.progress && !prog.progress.completed) {
          setResumeAt(Math.max(0, prog.progress.positionSeconds))
        }
        setSaved(!!bm.bookmarks?.some((b) => b.videoSlug === slug))
      } catch { /* progress is optional — playback works without it */ }
      finally { if (!cancelled) setSavedChecked(true) }
    })()
    return () => { cancelled = true }
  }, [user, video, slug])

  // ---- progress persistence (spec §11) -----------------------------------
  const persistProgress = useCallback(
    (pos: number, dur: number, event?: 'start' | 'complete') => {
      if (!user || !video) return
      lastPosRef.current = { pos, dur }
      void apiJson('/api/learning/progress', 'POST', {
        videoSlug: slug,
        positionSeconds: Math.round(pos),
        durationSeconds: Math.round(dur || 0),
        ...(event ? { event } : {}),
      }).catch(() => { /* offline save retries on the next heartbeat */ })
    },
    [user, video, slug],
  )

  // Save on visibility change + navigation (spec §11).
  useEffect(() => {
    const flush = () => {
      const { pos, dur } = lastPosRef.current
      if (pos > 5) persistProgress(pos, dur)
    }
    const onVis = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      flush()
    }
  }, [persistProgress])

  const onPlayerProgress = useCallback(
    (pos: number, dur: number) => {
      if (!saveTimerRef.current) {
        saveTimerRef.current = window.setInterval(() => {
          const p = lastPosRef.current
          if (p.pos > 5) persistProgress(p.pos, p.dur)
        }, SAVE_DEBOUNCE_MS)
      }
      lastPosRef.current = { pos, dur }
    },
    [persistProgress],
  )

  const onPlayerFirstPlay = useCallback(() => {
    if (user) persistProgress(Math.max(3, lastPosRef.current.pos || resumeAt), lastPosRef.current.dur, 'start')
  }, [user, persistProgress, resumeAt])

  const onPlayerError = useCallback((err: PlayerErrorKind) => {
    if (reportedErrorRef.current) return
    reportedErrorRef.current = true
    if (!user) return
    void apiJson('/api/learning/progress', 'POST', {
      videoSlug: slug,
      positionSeconds: 0,
      durationSeconds: 0,
      event: 'start', // error events ride through the learning store's event API
      errorDetail: err.message,
    }).catch(() => {})
  }, [user, slug])

  const onPlayerCompleted = useCallback(() => {
    const { pos, dur } = lastPosRef.current
    if (user) persistProgress(dur || pos, dur || pos, 'complete')
  }, [user, persistProgress])

  // ---- bookmark toggle ------------------------------------------------------
  const toggleSave = useCallback(async () => {
    if (!user) return
    try {
      const res = await apiJson<{ saved: boolean }>('/api/learning/bookmarks', 'POST', { videoSlug: slug })
      setSaved(res.saved)
    } catch { /* keep the current state on failure */ }
  }, [user, slug])

  // ---- feedback ---------------------------------------------------------------
  const sendFeedback = useCallback(async () => {
    if (!feedbackGiven || feedbackSending) return
    setFeedbackSending(true)
    try {
      await apiJson('/api/learning/feedback', 'POST', {
        videoSlug: slug,
        rating: feedbackGiven,
        message: feedbackMsg,
      })
      setFeedbackSent(true)
    } catch {
    } finally {
      setFeedbackSending(false)
    }
  }, [feedbackGiven, feedbackMsg, feedbackSending, slug])

  // ---- derived ----------------------------------------------------------------
  const poster = useMemo(() => {
    if (!video) return null
    if (video.artworkUrl) return video.artworkUrl
    if (video.source?.kind === 'youtube' && video.videoId) return video.thumbnailUrl ?? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
    return video.thumbnailUrl ?? null
  }, [video])

  const playerSource = useMemo(() => {
    if (!video) return null
    const src = video.source ?? (video.videoId ? { kind: 'youtube' as const, videoId: video.videoId, watchUrl: video.youtubeUrl } : null)
    if (!src || src.kind === 'external') return null
    if (src.kind === 'youtube') return { kind: 'youtube' as const, videoId: src.videoId }
    return {
      kind: 'hosted' as const,
      provider: src.provider,
      embedUrl: src.provider === 'bunny'
        ? bunnyEmbedUrl(src.videoId)
        : cloudflareEmbedUrl(src.videoId),
      videoId: src.videoId,
    }
  }, [video])

  const platformVideo = useMemo<SocialVideoEmbedDTO | null>(() => {
    if (!video) return null
    const source = video.source
    if (source?.kind === 'external') {
      return { provider: source.provider, platformName: source.platformName, mode: source.mode, aspectRatio: source.aspectRatio, url: source.url, embedUrl: source.embedUrl, videoId: source.videoId, thumbnailUrl: poster }
    }
    // Legacy data may contain a supported non-YouTube URL without an explicit source object.
    if (!source && video.youtubeUrl) {
      const parsed = parseSocialVideo(video.youtubeUrl)
      if (parsed && parsed.provider !== 'youtube') return { ...parsed, thumbnailUrl: poster }
    }
    return null
  }, [video, poster])

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="aspect-video w-full rounded-2xl" />
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    )
  }

  if (failed || !video) {
    return (
      <EmptyState
        icon={RefreshCw}
        title="Tutorial not found"
        description="This guide may have been unpublished or the link is incorrect."
        action={
          <Button variant="outline" onClick={() => navigate({ name: 'website-features' })}>
            Back to the library
          </Button>
        }
      />
    )
  }

  const openVideo = (s: string) => navigate({ name: 'website-features-video', slug: s })

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        <button type="button" onClick={() => navigate({ name: 'feed' })} className="inline-flex items-center gap-1 hover:text-foreground">
          <Home className="h-3.5 w-3.5" aria-hidden="true" />
          Home
        </button>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <button type="button" onClick={() => navigate({ name: 'website-features' })} className="hover:text-foreground">
          Learning Hub
        </button>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="truncate text-foreground" dir="auto">{video.title}</span>
      </nav>

      {/* Player — loads only on user click (facade). */}
      {platformVideo && (
        <SocialVideoEmbed video={platformVideo} className="mx-auto w-full max-w-4xl shadow-lg" />
      )}
      {playerSource && (
        <HybridPlayer
          source={playerSource}
          title={video.title}
          posterUrl={poster}
          startAt={resumeAt}
          tracks={video.subtitles}
          className="mx-auto w-full max-w-4xl shadow-lg"
          onProgress={onPlayerProgress}
          onFirstPlay={onPlayerFirstPlay}
          onError={onPlayerError}
          onCompleted={onPlayerCompleted}
          seekRef={(fn) => { seekFnRef.current = fn }}
          speedRef={(fn) => { speedFnRef.current = fn }}
        />
      )}

      {/* Title + meta + actions */}
      <div className="mx-auto w-full max-w-4xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {video.categoryName && (
            <Badge variant="secondary" className="cursor-pointer px-2.5 py-1 text-xs">
              {video.categoryName}
            </Badge>
          )}
          {video.durationText && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              {video.durationText}
            </span>
          )}
          {video.views !== undefined && (
            <span className="text-xs text-muted-foreground">{video.views} views</span>
          )}
          {video.sourceLabel && (
            <span className="text-xs text-muted-foreground">· {video.sourceLabel}</span>
          )}
        </div>
        <h1 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl" dir="auto"><FormattedText text={video.title} inline /></h1>
        {video.shortDescription && (
          <div className="text-sm leading-relaxed text-muted-foreground" dir="auto"><FormattedText text={video.shortDescription} /></div>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button size="sm" variant="outline" onClick={() => void toggleSave()} disabled={!user || !savedChecked} aria-pressed={saved}>
            <Bookmark className={cn('mr-1.5 h-3.5 w-3.5', saved && 'fill-amber-500 text-amber-500')} aria-hidden="true" />
            {saved ? 'Saved' : 'Save for later'}
          </Button>
          {resumeAt > 3 && (
            <Button size="sm" variant="ghost" onClick={() => { setResumeAt(0); seekFnRef.current?.(0) }}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Start again
            </Button>
          )}
          <div className="ml-auto">
            <SpeedControl
              value={speed}
              onChange={(r) => {
                setSpeed(r)
                speedFnRef.current?.(r)
                try { window.localStorage.setItem('mux-playback-speed', String(r)) } catch { /* private mode */ }
              }}
            />
          </div>
        </div>
        {video.creatorName && (
          <div className="flex items-center gap-2 pt-1">
            {video.creatorLogoUrl ? <img src={video.creatorLogoUrl} alt="" className="h-6 w-6 rounded-full object-cover" /> : null}
            <span className="text-sm font-medium" dir="auto">{video.creatorName}</span>
          </div>
        )}
      </div>

      {/* Full description */}
      {video.fullDescription && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <NotebookPen className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            About this tutorial
          </h2>
          <div className="mt-2 text-sm leading-relaxed text-muted-foreground" dir="auto">
            <FormattedText text={video.fullDescription} />
          </div>
        </div>
      )}

      {/* Chapters — collapsible, click = seek (spec §15) */}
      {video.chapters.length > 0 && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border bg-card">
          <button
            type="button"
            onClick={() => setChaptersOpen((o) => !o)}
            aria-expanded={chaptersOpen}
            className="flex w-full items-center justify-between p-4 text-left sm:px-5"
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <ListVideo className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Chapters ({video.chapters.length})
            </span>
            <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', chaptersOpen && 'rotate-180')} aria-hidden="true" />
          </button>
          {chaptersOpen && (
            <ol className="space-y-1 border-t px-4 py-3 sm:px-5">
              {video.chapters.map((c, i) => {
                const secs = chapterToSeconds(c.timestamp)
                return (
                  <li key={`${c.timestamp}-${i}`}>
                    <button
                      type="button"
                      onClick={() => seekFnRef.current?.(secs)}
                      className="flex w-full items-baseline gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted"
                    >
                      <span className="shrink-0 rounded bg-violet-500/10 px-1.5 py-0.5 font-mono text-xs tabular-nums text-violet-700 dark:text-violet-300">
                        {c.timestamp}
                      </span>
                      <span dir="auto" className="flex-1"><FormattedText text={c.title} inline /></span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">jump</span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      )}

      {/* Step-by-step supporting content */}
      {video.supporting.steps.length > 0 && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <NotebookPen className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Step-by-step instructions
          </h2>
          <ol className="mt-3 space-y-3.5">
            {video.supporting.steps.map((s, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-500/10 text-xs font-bold text-violet-600 dark:text-violet-400">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold" dir="auto"><FormattedText text={s.title} inline /></div>
                  {s.body && <div className="mt-0.5 text-sm leading-relaxed text-muted-foreground" dir="auto"><FormattedText text={s.body} /></div>}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Notes */}
      {video.supporting.notes.length > 0 && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-amber-700 dark:text-amber-400">Important notes</h2>
          <ul className="mt-2 space-y-1.5">
            {video.supporting.notes.map((n, i) => (
              <li key={i} className="flex gap-2 text-sm leading-relaxed text-muted-foreground" dir="auto">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                <FormattedText text={n} inline />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Helpful links */}
      {video.supporting.links.length > 0 && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">Helpful links</h2>
          <ul className="mt-2.5 space-y-2">
            {video.supporting.links.map((l, i) => (
              <li key={i}>
                <a
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                  dir="auto"
                >
                  <FormattedText text={l.label} inline />
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Feedback — optional, after watching (spec §20) */}
      {user && !feedbackSent && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <HelpCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Was this tutorial helpful?
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                { id: 'yes' as const, label: 'Yes, I understood', icon: ThumbsUp },
                { id: 'partial' as const, label: 'Partially understood', icon: Star },
                { id: 'help' as const, label: 'I still need help', icon: MessageCircle },
              ]
            ).map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setFeedbackGiven(o.id)}
                aria-pressed={feedbackGiven === o.id}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors',
                  feedbackGiven === o.id
                    ? 'border-violet-600 bg-violet-600 text-white'
                    : 'border-border text-muted-foreground hover:border-violet-500/40 hover:text-foreground',
                )}
              >
                <o.icon className="h-3.5 w-3.5" aria-hidden="true" />
                {o.label}
              </button>
            ))}
          </div>
          {feedbackGiven && (
            <div className="mt-3 space-y-2">
              <textarea
                value={feedbackMsg}
                onChange={(e) => setFeedbackMsg(e.target.value)}
                placeholder={feedbackGiven === 'help' ? 'What would you like us to explain better?' : 'Anything else? (optional)'}
                maxLength={800}
                rows={2}
                dir="auto"
                aria-label="Feedback message (optional)"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              />
              <Button size="sm" onClick={() => void sendFeedback()} disabled={feedbackSending}>
                {feedbackSending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Send feedback
              </Button>
            </div>
          )}
        </div>
      )}
      {feedbackSent && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-4 text-sm text-emerald-700 dark:text-emerald-400" role="status">
          <CheckCircle2 className="mr-1.5 inline h-4 w-4" aria-hidden="true" />
          Thanks — your feedback helps us improve the tutorials.
        </div>
      )}

      {/* Prev / Next */}
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3">
        {video.prevSlug ? (
          <Button variant="outline" size="sm" onClick={() => openVideo(video.prevSlug!)}>
            <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
            Previous
          </Button>
        ) : <span />}
        <Button variant="ghost" size="sm" onClick={() => navigate({ name: 'website-features' })}>
          <ListVideo className="mr-1.5 h-4 w-4" aria-hidden="true" />
          All tutorials
        </Button>
        {video.nextSlug ? (
          <Button variant="outline" size="sm" onClick={() => openVideo(video.nextSlug!)}>
            Next
            <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
          </Button>
        ) : <span />}
      </div>

      {/* Related — compact rows (spec §17; curated first, then same category) */}
      {video.related && video.related.length > 0 && (
        <section aria-label="Related tutorials" className="mx-auto w-full max-w-4xl space-y-2.5">
          <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Related tutorials</h2>
          {video.related.slice(0, 6).map((v) => (
            <TutorialRow key={v.id} video={v} onOpen={openVideo} />
          ))}
        </section>
      )}

      {/* Bottom back */}
      <div className="pt-2">
        <Button variant="ghost" size="sm" onClick={() => navigate({ name: 'website-features' })}>
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Learning Hub
        </Button>
      </div>
    </div>
  )
}

function chapterToSeconds(stamp: string): number {
  const parts = stamp.split(':').map((p) => parseInt(p, 10))
  if (parts.length === 3 && !parts.some(isNaN)) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2 && !parts.some(isNaN)) return parts[0] * 60 + parts[1]
  return 0
}

/** Provider embed URL builders (documented patterns; ids are validated upstream). */
function bunnyEmbedUrl(videoId: string): string {
  // The library id is embedded at upload time; the watch route resolves the
  // full URL. For safety the embed uses the documented iframe host pattern.
  return `https://iframe.mediadelivery.net/embed/${process.env.NEXT_PUBLIC_BUNNY_LIBRARY_ID ?? ''}/${videoId}?autoplay=false`
}

function cloudflareEmbedUrl(videoId: string): string {
  return `https://customer-${process.env.NEXT_PUBLIC_CLOUDFLARE_ACCOUNT_ID ?? ''}.cloudflarestream.com/${videoId}/iframe`
}
