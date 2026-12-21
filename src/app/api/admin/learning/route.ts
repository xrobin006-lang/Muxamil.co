import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import { listWatchEvents, listHealth, listAllFeedback, type WatchEvent } from '@/lib/learning/learning-store'
import { listWfVideosAll, activeSourceOf } from '@/lib/wf-store'
import { hostedVideoStatus, providerConfigured, desiredProvider } from '@/lib/video-hosting'

/**
 * Admin → Learning Hub intelligence (spec §18/§19/§20).
 *
 * GET /api/admin/learning?view=analytics&range=today|7d|30d|all[&from=&to=]
 *    Video analytics from REAL recorded events — no fake numbers. Unique
 *    viewers counted by viewerKey, not by raw event count.
 * GET ?view=health
 *    Per-video health with recheck (provider status for hosted, oEmbed
 *    probe for YouTube). Manual verification is always available.
 * GET ?view=feedback
 *    Feedback history + tutorials needing improvement.
 * PATCH { slug, action:'recheck' }
 *    Re-run the health check for one video now.
 */
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    const view = req.nextUrl.searchParams.get('view') ?? 'analytics'
    if (view === 'health') return healthView()
    if (view === 'feedback') return feedbackView()

    // ---- analytics ----
    const range = req.nextUrl.searchParams.get('range') ?? '30d'
    let sinceMs: number | null = null
    if (range === 'today') {
      const d = new Date()
      d.setHours(0, 0, 0, 0)
      sinceMs = d.getTime()
    } else if (range === '7d') sinceMs = Date.now() - 7 * 86400_000
    else if (range === '30d') sinceMs = Date.now() - 30 * 86400_000
    else if (range === 'custom') {
      const from = Date.parse(req.nextUrl.searchParams.get('from') || '')
      const to = Date.parse(req.nextUrl.searchParams.get('to') || '')
      if (!Number.isNaN(from) && !Number.isNaN(to)) {
        sinceMs = from
        // to is applied below as an upper bound
      }
    }
    const toMs = range === 'custom' ? (() => { const t = Date.parse(req.nextUrl.searchParams.get('to') || ''); return Number.isNaN(t) ? null : t })() : null

    const events = (await listWatchEvents(sinceMs)).filter((e) => toMs === null || Date.parse(e.createdAt) <= toMs)
    const videos = await listWfVideosAll()
    const bySlug = new Map(videos.map((v) => [v.slug, v]))

    // Per-video aggregation.
    type Row = {
      slug: string; title: string; category: string | null; source: string
      views: number; uniqueViewers: number; avgWatchSeconds: number
      completionRate: number; incomplete: number; completes: number
    }
    const rows: Row[] = []
    const perVideo = new Map<string, { events: WatchEvent[]; viewers: Set<string> }>()

    for (const e of events) {
      if (!perVideo.has(e.videoSlug)) perVideo.set(e.videoSlug, { events: [], viewers: new Set() })
      const slot = perVideo.get(e.videoSlug)!
      slot.events.push(e)
      // A unique viewer = a start or resume event per viewerKey; repeated
      // playback events never inflate the count.
      if (e.kind === 'start' || e.kind === 'resume') slot.viewers.add(e.viewerKey)
    }

    for (const [slug, slot] of perVideo) {
      const v = bySlug.get(slug)
      if (!v) continue // events for a since-deleted tutorial — still honest
      const starts = slot.events.filter((e) => e.kind === 'start')
      const views = starts.length
      const watchPositions = slot.events.filter((e) => e.kind === 'heartbeat' || e.kind === 'complete' || e.kind === 'resume')
        .map((e) => e.positionSeconds).filter((p) => p > 0)
      const lastByViewer = new Map<string, number>()
      for (const e of slot.events) {
        if (e.kind === 'heartbeat' || e.kind === 'complete') {
          lastByViewer.set(e.viewerKey, Math.max(lastByViewer.get(e.viewerKey) ?? 0, e.positionSeconds))
        }
      }
      const avgWatch = lastByViewer.size > 0
        ? Math.round([...lastByViewer.values()].reduce((a, b) => a + b, 0) / lastByViewer.size)
        : watchPositions.length > 0
          ? Math.round(watchPositions.reduce((a, b) => a + b, 0) / watchPositions.length)
          : 0
      const completes = slot.events.filter((e) => e.kind === 'complete').length
      const completionRate = views > 0 ? Math.round((completes / views) * 100) : 0
      const src = activeSourceOf(v)
      rows.push({
        slug,
        title: v.title,
        category: v.categorySlug,
        source: src?.kind === 'hosted' ? `${src.provider} (hosted)` : src?.kind === 'external' ? src.platformName : 'YouTube',
        views,
        uniqueViewers: slot.viewers.size,
        avgWatchSeconds: avgWatch,
        completionRate,
        incomplete: views - completes > 0 ? views - completes : 0,
        completes,
      })
    }
    rows.sort((a, b) => b.views - a.views)

    const totals = {
      videosTracked: rows.length,
      totalViews: rows.reduce((a, r) => a + r.views, 0),
      uniqueViewers: new Set(events.filter((e) => e.kind === 'start' || e.kind === 'resume').map((e) => e.viewerKey)).size,
      avgWatchSeconds: rows.length > 0 ? Math.round(rows.reduce((a, r) => a + r.avgWatchSeconds, 0) / rows.length) : 0,
      completionRate: (() => {
        const views = rows.reduce((a, r) => a + r.views, 0)
        const completes = rows.reduce((a, r) => a + r.completes, 0)
        return views > 0 ? Math.round((completes / views) * 100) : 0
      })(),
      playbackErrors: events.filter((e) => e.kind === 'error').length,
    }

    const categories = new Map<string, number>()
    for (const r of rows) {
      const key = r.category ?? 'Uncategorized'
      categories.set(key, (categories.get(key) ?? 0) + r.views)
    }

    return ok({
      range,
      totals,
      rows,
      popularCategories: [...categories.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6),
      mostWatched: rows.slice(0, 5),
      leastWatched: [...rows].sort((a, b) => a.views - b.views).slice(0, 5),
      note: 'Computed from recorded playback events only.',
    })
  })
}

async function healthView() {
  const videos = await listWfVideosAll()
  const saved = await listHealth()
  const savedBySlug = new Map(saved.map((h) => [h.videoSlug, h]))
  const rows = videos.map((v) => {
    const src = activeSourceOf(v)
    const h = savedBySlug.get(v.slug)
    return {
      slug: v.slug,
      title: v.title,
      source: src?.kind === 'hosted' ? `${src.provider} (hosted)` : src?.kind === 'youtube' ? 'YouTube' : 'None',
      status: v.status,
      state: h?.state ?? 'working',
      errorDetail: h?.errorDetail ?? null,
      lastCheckedAt: h?.lastCheckedAt ?? null,
      checkedBy: h?.checkedBy ?? null,
    }
  })
  return ok({ rows, hostedConfigured: providerConfigured(), provider: desiredProvider() })
}

async function feedbackView() {
  const all = await listAllFeedback()
  const positive = all.filter((f) => f.rating === 'yes')
  const needsHelp = all.filter((f) => f.rating === 'help')
  return ok({
    total: all.length,
    positive: positive.length,
    partial: all.filter((f) => f.rating === 'partial').length,
    needingHelp: needsHelp.length,
    history: all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 200),
  })
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    const body = (await req.json().catch(() => null)) as { slug?: string; action?: string } | null
    if (body?.action !== 'recheck' || typeof body.slug !== 'string') return fail('Unsupported action.')

    const videos = await listWfVideosAll()
    const video = videos.find((v) => v.slug === body.slug)
    if (!video) return errors.notFound('Video')

    const src = activeSourceOf(video)
    const { saveHealth } = await import('@/lib/learning/learning-store')

    if (src?.kind === 'hosted') {
      if (!providerConfigured()) {
        return fail('Hosted provider is not configured — cannot recheck. Verify manually.', 503)
      }
      const status = await hostedVideoStatus(src.provider, src.videoId)
      const state = status.state === 'ready' ? 'working' : status.state === 'processing' ? 'processing' : status.state === 'removed' ? 'unavailable' : 'playback-issue'
      const row = await saveHealth(video.slug, src, state, status.detail ?? null, 'manual')
      return ok({ health: row, providerStatus: status })
    }

    if (src?.kind === 'youtube') {
      // oEmbed probe — a 4xx is authoritative "unavailable/blocked", any
      // other result is unknown (never classified broken off a network miss).
      try {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${src.videoId}`)}&format=json`,
          { cache: 'no-store' },
        )
        if (res.ok) {
          const row = await saveHealth(video.slug, src, 'working', null, 'manual')
          return ok({ health: row })
        }
        if (res.status >= 400 && res.status < 500) {
          const row = await saveHealth(video.slug, src, 'unavailable', `YouTube reports unavailable/embed-blocked (status ${res.status}).`, 'manual')
          return ok({ health: row })
        }
        const row = await saveHealth(video.slug, src, 'working', 'Probe inconclusive (network) — kept as working; verify manually.', 'manual')
        return ok({ health: row })
      } catch {
        const row = await saveHealth(video.slug, src, 'working', 'Probe failed (network) — kept as working; verify manually.', 'manual')
        return ok({ health: row })
      }
    }

    return fail('This tutorial has no video source to check.')
  })
}
