'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Clock3,
  Compass,
  Loader2,
  Play,
  RefreshCw,
  Search,
  SearchX,
  Star,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '../components/empty-state'
import { WfVideoCard } from '../components/wf-video-card'
import { apiGet } from '@/lib/api-client'
import { useAppStore } from '@/stores/app-store'
import { cn } from '@/lib/utils'
import type { WfCategoryDTO, WfVideoDTO } from '@/lib/types'

/**
 * Website Features — dedicated Video Library (spec §5.3).
 * Route: "website-features" view. Back navigation, search, featured video,
 * category filters, video grid, recently added.
 */

type LibraryResponse = {
  categories: WfCategoryDTO[]
  videos: WfVideoDTO[]
  featuredSlug: string | null
}

const SEARCH_DEBOUNCE_MS = 300

export default function WebsiteFeaturesView() {
  const navigate = useAppStore((s) => s.navigate)
  const [data, setData] = useState<LibraryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setQ(searchInput.trim()), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [searchInput])

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/website-features')
      if (!res.ok) throw new Error()
      setData((await res.json()) as LibraryResponse)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Initial load: state transitions all happen after the await (async
    // boundary), so the effect body itself stays render-safe.
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  const videos = useMemo(() => data?.videos ?? [], [data])
  const categories = useMemo(() => data?.categories ?? [], [data])

  const filtered = useMemo(() => {
    let list = videos
    if (category) list = list.filter((v) => v.categorySlug === category)
    if (q) {
      const needle = q.toLowerCase()
      list = list.filter(
        (v) => v.title.toLowerCase().includes(needle) || v.shortDescription.toLowerCase().includes(needle),
      )
    }
    return list
  }, [videos, category, q])

  const featured = useMemo(() => {
    if (!data?.featuredSlug) return null
    return videos.find((v) => v.slug === data.featuredSlug) ?? null
  }, [data, videos])

  const recent = useMemo(
    () =>
      [...videos]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 4),
    [videos],
  )

  const openVideo = (slug: string) => navigate({ name: 'website-features-video', slug })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => navigate({ name: 'feed' })} aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </Button>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Website Features</p>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Explore &amp; Learn</h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Discover how Muxamil.co works through clear, practical and easy-to-follow video guides.
          </p>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search guides…"
          className="h-11 pl-9"
          aria-label="Search video guides"
        />
      </div>

      {loading ? (
        <div className="space-y-5" aria-busy="true">
          <Skeleton className="aspect-[21/9] w-full rounded-2xl" />
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-8 w-24 rounded-full" />
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="aspect-video w-full rounded-xl" />
            ))}
          </div>
        </div>
      ) : failed ? (
        <EmptyState
          icon={RefreshCw}
          title="Couldn't load the library"
          description="Please check your connection and try again."
          action={
            <Button variant="outline" onClick={() => void load()}>
              Retry
            </Button>
          }
        />
      ) : (
        <>
          {/* Featured video */}
          {featured && !q && !category && (
            <section aria-label="Featured video" className="overflow-hidden rounded-2xl border bg-card shadow-sm">
              <div className="grid lg:grid-cols-2">
                <button
                  type="button"
                  onClick={() => openVideo(featured.slug)}
                  className="group relative block aspect-video w-full overflow-hidden bg-black"
                  aria-label={`Watch featured video: ${featured.title}`}
                >
                  { }
                  <img
                    src={featured.thumbnailUrl ?? `https://i.ytimg.com/vi/${featured.videoId}/hqdefault.jpg`}
                    alt=""
                    className="h-full w-full object-cover opacity-90 transition duration-300 group-hover:scale-[1.02] group-hover:opacity-100"
                  />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600/95 text-white shadow-xl transition-transform group-hover:scale-110">
                      <Play className="ml-1 h-7 w-7" fill="currentColor" aria-hidden="true" />
                    </span>
                  </span>
                </button>
                <div className="flex flex-col justify-center gap-3 p-5 sm:p-6">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                      <Star className="h-3 w-3" fill="currentColor" aria-hidden="true" />
                      Featured guide
                    </span>
                    {featured.categoryName && (
                      <span className="rounded-full border px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                        {featured.categoryName}
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-bold leading-snug tracking-tight sm:text-xl" dir="auto">
                    {featured.title}
                  </h2>
                  {featured.shortDescription && (
                    <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground" dir="auto">
                      {featured.shortDescription}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    {featured.durationText && (
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                        {featured.durationText}
                      </span>
                    )}
                    {featured.creatorName && <span dir="auto">By {featured.creatorName}</span>}
                  </div>
                  <div>
                    <Button size="sm" onClick={() => openVideo(featured.slug)}>
                      <Play className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      Watch video
                    </Button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Category chips */}
          <section aria-label="Categories" className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Compass className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Browse by category</span>
            </div>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-thin">
              <button
                type="button"
                onClick={() => setCategory(null)}
                aria-pressed={category === null}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
                  category === null
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
                )}
              >
                All guides
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(category === c.slug ? null : c.slug)}
                  aria-pressed={category === c.slug}
                  className={cn(
                    'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
                    category === c.slug
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
                  )}
                >
                  {c.name}
                  <span className={cn('rounded-full px-1.5 text-[10px] font-semibold tabular-nums', category === c.slug ? 'bg-primary-foreground/20' : 'bg-muted')}>
                    {c.videoCount ?? 0}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Video grid */}
          {filtered.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title={q || category ? 'No guides match' : 'No guides yet'}
              description={
                q || category
                  ? 'Try different keywords or another category.'
                  : 'Video guides will appear here once the admin publishes them.'
              }
              action={
                q || category ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearchInput('')
                      setCategory(null)
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <section aria-label="Video guides" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((v) => (
                <WfVideoCard key={v.id} video={v} onOpen={openVideo} />
              ))}
            </section>
          )}

          {/* Recently added */}
          {!q && !category && recent.length > 0 && (
            <section aria-label="Recently added" className="space-y-3">
              <div className="flex items-center gap-2 px-1">
                <Clock3 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recently added</span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {recent.map((v) => (
                  <WfVideoCard key={v.id} video={v} onOpen={openVideo} />
                ))}
              </div>
            </section>
          )}

          {/* Footer note */}
          <p className="flex items-center justify-center gap-1 pb-2 text-center text-xs text-muted-foreground">
            All guides play through the official YouTube player
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
            nothing leaves Muxamil.co
          </p>
        </>
      )}
    </div>
  )
}
