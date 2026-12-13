'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft, Bookmark, CheckCircle2, ChevronRight, Clock3, Compass,
  Loader2, PauseCircle, Play, RefreshCw, RotateCcw, Search, SearchX,
  Sparkles, GraduationCap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '../components/empty-state'
import { TutorialRow } from '../components/tutorial-row'
import { apiGet, apiJson } from '@/lib/api-client'
import { useAppStore } from '@/stores/app-store'
import { cn } from '@/lib/utils'
import type { WfCategoryDTO, WfVideoDTO } from '@/lib/types'

/**
 * MUXAMIL LEARNING HUB — tutorial library (spec §5/§6/§12/§13).
 *
 * One unified compact list, single-column horizontal rows (never a YouTube
 * gallery, never 3-column grids, never duplicated Featured/Recent sections).
 * Sections: search + category chips + Clear-all → My Learning Progress →
 * Continue Learning → the tutorial list. No video players load here; the
 * play indicator opens the existing watch route.
 */

type LibraryResponse = {
  categories: WfCategoryDTO[]
  videos: WfVideoDTO[]
  featuredSlug: string | null
  progress?: Array<{
    videoSlug: string
    positionSeconds: number
    durationSeconds: number
    completionPct: number
    completed: boolean
    updatedAt: string
  }>
  bookmarkedSlugs?: string[]
}

const SEARCH_DEBOUNCE_MS = 300

function fmtPos(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  return `${m}:${String(sec).padStart(2, '0')}`
}

export default function WebsiteFeaturesView() {
  const navigate = useAppStore((s) => s.navigate)
  const [data, setData] = useState<LibraryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [savedOnly, setSavedOnly] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setQ(searchInput.trim()), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [searchInput])

  const load = useCallback(async () => {
    try {
      const res = await apiGet<LibraryResponse>('/api/website-features')
      setData(res)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  const videos = useMemo(() => data?.videos ?? [], [data])
  const categories = useMemo(() => data?.categories ?? [], [data])
  const progressBySlug = useMemo(() => {
    const m = new Map<string, NonNullable<LibraryResponse['progress']>[number]>()
    for (const p of data?.progress ?? []) m.set(p.videoSlug, p)
    return m
  }, [data])
  const bookmarked = useMemo(() => new Set(data?.bookmarkedSlugs ?? []), [data])

  const filtersActive = q !== '' || category !== null || savedOnly

  const filtered = useMemo(() => {
    let list = videos
    if (category) list = list.filter((v) => v.categorySlug === category)
    if (savedOnly) list = list.filter((v) => bookmarked.has(v.slug))
    if (q) {
      const needle = q.toLowerCase()
      list = list.filter((v) => {
        const hay = [
          v.title,
          v.shortDescription,
          v.categoryName ?? '',
          v.featureName ?? '',
          ...(v.tags ?? []),
        ].join(' ').toLowerCase()
        return hay.includes(needle)
      })
    }
    return list
  }, [videos, category, q, savedOnly, bookmarked])

  const continueList = useMemo(() => {
    if (!data?.progress) return []
    return videos
      .filter((v) => {
        const p = progressBySlug.get(v.slug)
        return !!p && !p.completed && p.positionSeconds >= 10
      })
      .sort((a, b) => Date.parse(progressBySlug.get(b.slug)?.updatedAt ?? '') - Date.parse(progressBySlug.get(a.slug)?.updatedAt ?? ''))
      .slice(0, 4)
  }, [videos, data, progressBySlug])

  const stats = useMemo(() => {
    if (!data?.progress) return null
    const total = videos.length
    const completed = data.progress.filter((p) => p.completed).length
    const inProgress = data.progress.filter((p) => !p.completed && p.positionSeconds >= 10).length
    return {
      total,
      completed,
      inProgress,
      notStarted: Math.max(0, total - completed - inProgress),
      overallPct: total > 0 ? Math.round(((completed + inProgress * 0.5) / total) * 100) : 0,
    }
  }, [data, videos])

  const openVideo = (slug: string) => navigate({ name: 'website-features-video', slug })

  const clearFilters = () => {
    setSearchInput('')
    setQ('')
    setCategory(null)
    setSavedOnly(false)
  }

  const removeContinue = async (slug: string) => {
    // Hiding from Continue = reset server progress; the tutorial itself and
    // its shared record are untouched (spec §13).
    try {
      await apiJson('/api/learning/progress', 'PUT', { videoSlug: slug, action: 'reset' })
      await load()
    } catch {
      /* keep the current list on failure */
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => navigate({ name: 'feed' })} aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </Button>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600 dark:text-violet-400">Muxamil Learning Hub</p>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl" dir="auto">Tutorials</h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Learn every Muxamil.co feature through short, practical video guides.
          </p>
        </div>
      </div>

      {/* Search + filters + Clear All Filters (spec §6) */}
      <section aria-label="Tutorial filters" className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search tutorials…"
            className="h-11 pl-9"
            aria-label="Search tutorials"
          />
        </div>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-thin" role="group" aria-label="Filter by category">
          <button
            type="button"
            onClick={() => setCategory(null)}
            aria-pressed={category === null}
            className={cn(
              'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
              category === null
                ? 'border-violet-600 bg-violet-600 text-white'
                : 'border-border bg-background text-muted-foreground hover:border-violet-500/40 hover:text-foreground',
            )}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            All tutorials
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
                  ? 'border-violet-600 bg-violet-600 text-white'
                  : 'border-border bg-background text-muted-foreground hover:border-violet-500/40 hover:text-foreground',
              )}
            >
              {c.name}
              <span className={cn('rounded-full px-1.5 text-[10px] font-semibold tabular-nums', category === c.slug ? 'bg-white/20' : 'bg-muted')}>
                {c.videoCount ?? 0}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSavedOnly((v) => !v)}
            aria-pressed={savedOnly}
            className={cn(
              'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
              savedOnly
                ? 'border-amber-500 bg-amber-500 text-white'
                : 'border-border bg-background text-muted-foreground hover:border-amber-500/40 hover:text-foreground',
            )}
          >
            <Bookmark className="h-3.5 w-3.5" fill={savedOnly ? 'currentColor' : 'none'} aria-hidden="true" />
            Saved
          </button>
        </div>
        {filtersActive && (
          <div className="flex items-center justify-between px-1">
            <p className="text-xs text-muted-foreground">
              {filtered.length} tutorial{filtered.length === 1 ? '' : 's'}
              {q && ` for “${q}”`}
            </p>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearFilters}>
              Clear all filters
            </Button>
          </div>
        )}
      </section>

      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading tutorials">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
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
          {/* MY LEARNING PROGRESS (spec §12) — real data only; hidden for anonymous */}
          {stats && stats.total > 0 && (
            <section
              aria-label="My learning progress"
              className="relative overflow-hidden rounded-2xl border border-violet-500/25 bg-[#14101f] p-4 shadow-sm"
            >
              <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-violet-600/20 blur-3xl" />
              <div className="relative flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
                    <GraduationCap className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-100">My Learning Progress</p>
                    <p className="text-xs text-slate-400">
                      Completed: {stats.completed} · In progress: {stats.inProgress} · Not started: {stats.notStarted}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold tabular-nums text-violet-300">{stats.overallPct}%</p>
                  <p className="text-[11px] text-slate-400">overall progress</p>
                </div>
              </div>
              <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={stats.overallPct} aria-valuemin={0} aria-valuemax={100} aria-label="Overall learning progress">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-[width] duration-700"
                  style={{ width: `${Math.max(stats.overallPct, 2)}%` }}
                />
              </div>
            </section>
          )}

          {/* CONTINUE LEARNING (spec §13) */}
          {continueList.length > 0 && !filtersActive && (
            <section aria-label="Continue learning" className="space-y-2.5">
              <div className="flex items-center gap-2 px-1">
                <PauseCircle className="h-4 w-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Continue learning</span>
              </div>
              {continueList.map((v) => {
                const p = progressBySlug.get(v.slug)!
                return (
                  <TutorialRow
                    key={v.slug}
                    video={v}
                    onOpen={openVideo}
                    bookmarked={bookmarked.has(v.slug)}
                    progressPct={p.completionPct}
                    progressLabel={`${fmtPos(p.positionSeconds)} / ${p.durationSeconds ? fmtPos(p.durationSeconds) : '—'}`}
                  />
                )
              })}
            </section>
          )}

          {/* THE TUTORIAL LIST (spec §5.2) — one unified single-column list */}
          {filtered.length === 0 ? (
            <EmptyState
              icon={savedOnly ? Bookmark : SearchX}
              title={filtersActive ? 'No tutorials match' : 'No tutorials yet'}
              description={
                filtersActive
                  ? 'Try different keywords, another category, or clear the filters.'
                  : 'Tutorials will appear here once the admin publishes them.'
              }
              action={
                filtersActive ? (
                  <Button variant="outline" onClick={clearFilters}>
                    Clear all filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <section aria-label="Tutorial list" className="mx-auto w-full max-w-3xl space-y-2.5">
              {filtered.map((v) => {
                const p = progressBySlug.get(v.slug)
                return (
                  <TutorialRow
                    key={v.id}
                    video={v}
                    onOpen={openVideo}
                    bookmarked={bookmarked.has(v.slug)}
                    progressPct={p?.completionPct}
                    progressLabel={p && !p.completed && p.positionSeconds >= 10 ? `${fmtPos(p.positionSeconds)} / ${p.durationSeconds ? fmtPos(p.durationSeconds) : '—'}` : undefined}
                  />
                )
              })}
              {/* Completed marker line for finished tutorials */}
              {filtered.some((v) => progressBySlug.get(v.slug)?.completed) && (
                <p className="flex items-center justify-center gap-1.5 pt-1 text-center text-xs text-muted-foreground">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="tabular-nums">
                    {filtered.filter((v) => progressBySlug.get(v.slug)?.completed).length} completed
                  </span>
                </p>
              )}
            </section>
          )}

          {/* Footer note */}
          <p className="flex items-center justify-center gap-1 pb-2 text-center text-xs text-muted-foreground">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Videos open on their own page — nothing loads until you press play
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
          </p>
        </>
      )}
    </div>
  )
}
