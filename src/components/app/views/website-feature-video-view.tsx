'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Home,
  ListVideo,
  NotebookPen,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '../components/empty-state'
import { WfVideoCard } from '../components/wf-video-card'
import { YouTubePlayer } from '../components/youtube-player'
import { apiGet } from '@/lib/api-client'
import { useAppStore } from '@/stores/app-store'
import type { WfVideoDTO } from '@/lib/types'

/**
 * Individual video watching page (spec §5.4).
 * Breadcrumb → player → title/category/duration → description → creator →
 * written supporting content (steps, notes, links, chapters) → related →
 * prev/next. The player is the page's focal point.
 */
export default function WebsiteFeatureVideoView({ slug }: { slug: string }) {
  const navigate = useAppStore((s) => s.navigate)
  const [video, setVideo] = useState<WfVideoDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const res = await apiGet<{ video: WfVideoDTO }>(`/api/website-features/${slug}`)
      setVideo(res.video)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [slug])

  useEffect(() => {
    // Initial load via a macrotask so the effect body stays render-safe
    // (all state transitions happen after the async boundary).
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [slug])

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
        title="Video not found"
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
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <button type="button" onClick={() => navigate({ name: 'feed' })} className="inline-flex items-center gap-1 hover:text-foreground">
          <Home className="h-3.5 w-3.5" aria-hidden="true" />
          Home
        </button>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <button type="button" onClick={() => navigate({ name: 'website-features' })} className="hover:text-foreground">
          Website Features
        </button>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="truncate text-foreground" dir="auto">
          {video.title}
        </span>
      </nav>

      {/* Player — the focal element */}
      <YouTubePlayer
        videoId={video.videoId}
        title={video.title}
        thumbnailUrl={video.thumbnailUrl ?? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`}
        className="mx-auto w-full max-w-4xl shadow-lg"
        autoLoad
      />

      {/* Title + meta */}
      <div className="mx-auto w-full max-w-4xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {video.categoryName && (
            <button type="button" onClick={() => navigate({ name: 'website-features' })}>
              <Badge variant="secondary" className="cursor-pointer px-2.5 py-1 text-xs">
                {video.categoryName}
              </Badge>
            </button>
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
        </div>
        <h1 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl" dir="auto">
          {video.title}
        </h1>
        {video.shortDescription && (
          <p className="text-sm leading-relaxed text-muted-foreground" dir="auto">
            {video.shortDescription}
          </p>
        )}
        {video.creatorName && (
          <div className="flex items-center gap-2 pt-1">
            {video.creatorLogoUrl ? (
               
              <img src={video.creatorLogoUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
            ) : null}
            <span className="text-sm font-medium" dir="auto">{video.creatorName}</span>
          </div>
        )}
      </div>

      {/* Full description */}
      {video.fullDescription && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <NotebookPen className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            About this guide
          </h2>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground" dir="auto">
            {video.fullDescription}
          </p>
        </div>
      )}

      {/* Chapters */}
      {video.chapters.length > 0 && (
        <div className="mx-auto w-full max-w-4xl rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <ListVideo className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Chapters
          </h2>
          <ol className="mt-2.5 space-y-1.5">
            {video.chapters.map((c, i) => (
              <li key={`${c.timestamp}-${i}`} className="flex items-baseline gap-3 text-sm">
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                  {c.timestamp}
                </span>
                <span dir="auto">{c.title}</span>
              </li>
            ))}
          </ol>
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
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold" dir="auto">{s.title}</p>
                  {s.body && (
                    <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground" dir="auto">{s.body}</p>
                  )}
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
                {n}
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
                  {l.label}
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Prev / Next */}
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3">
        {video.prevSlug ? (
          <Button variant="outline" size="sm" onClick={() => openVideo(video.prevSlug!)}>
            <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
            Previous
          </Button>
        ) : (
          <span />
        )}
        <Button variant="ghost" size="sm" onClick={() => navigate({ name: 'website-features' })}>
          <ListVideo className="mr-1.5 h-4 w-4" aria-hidden="true" />
          All guides
        </Button>
        {video.nextSlug ? (
          <Button variant="outline" size="sm" onClick={() => openVideo(video.nextSlug!)}>
            Next
            <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
          </Button>
        ) : (
          <span />
        )}
      </div>

      {/* Related videos */}
      {video.related && video.related.length > 0 && (
        <section aria-label="Related guides" className="mx-auto w-full max-w-4xl space-y-3">
          <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Related guides</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {video.related.map((v) => (
              <WfVideoCard key={v.id} video={v} onOpen={openVideo} />
            ))}
          </div>
        </section>
      )}

      {/* Bottom back */}
      <div className="pt-2">
        <Button variant="ghost" size="sm" onClick={() => navigate({ name: 'website-features' })}>
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Website Features
        </Button>
      </div>
    </div>
  )
}
