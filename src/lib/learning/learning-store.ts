import { KV, kvRead, kvList, kvWrite, kvDelete } from '../feature-store'
import { freshId, nowIso } from '@/lib/supabase'
import { normalizeSource, type TutorialSource, type VideoProvider } from '@/lib/video-hosting'

/**
 * Muxamil Learning Hub — learning-domain store (KV convention, spec §34).
 *
 * New collections extend the existing `mux:` KV namespaces (established
 * platform convention — the live Supabase project accepts no DDL, see
 * src/lib/feature-store.ts). All rows remain additive; nothing existing is
 * rewritten or deleted.
 *
 * Layout:
 *   mux:wf_video:<slug>              → (extended by wf-store.buildWfVideo)
 *   mux:wf_progress:<userId>:<slug>  → one playback-progress row per user+video
 *   mux:wf_bookmark:<userId>:<slug>  → one saved-tutorial row per user+video
 *   mux:wf_feedback:<videoSlug>:<userId> → one feedback row per user+video
 *   mux:wf_event:<id>                → analytics event rows (append-only)
 *   mux:wf_health:<videoSlug>        → last health check per video
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PlaybackProgress = {
  videoSlug: string
  userId: string
  /** Last known playback position in seconds (0 when never started). */
  positionSeconds: number
  /** Total duration in seconds when known (0 = unknown). */
  durationSeconds: number
  /** 0..100 */
  completionPct: number
  completed: boolean
  startedAt: string | null
  updatedAt: string
}

export type SavedTutorial = {
  videoSlug: string
  userId: string
  savedAt: string
}

export type FeedbackRating = 'yes' | 'partial' | 'help'

export type TutorialFeedback = {
  videoSlug: string
  userId: string
  rating: FeedbackRating
  message: string
  createdAt: string
}

export type WatchEventKind = 'start' | 'heartbeat' | 'complete' | 'error' | 'resume'

export type WatchEvent = {
  id: string
  videoSlug: string
  userId: string | null
  viewerKey: string
  kind: WatchEventKind
  positionSeconds: number
  durationSeconds: number
  playbackSource: 'youtube' | VideoProvider
  errorDetail: string | null
  createdAt: string
}

export type VideoHealthRow = {
  videoSlug: string
  source: TutorialSource | null
  state: 'working' | 'processing' | 'playback-issue' | 'unavailable' | 'upload-failed'
  errorDetail: string | null
  lastCheckedAt: string
  checkedBy: 'auto' | 'manual'
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

const K = {
  progress: (userId: string, slug: string) => `mux:wf_progress:${userId}:${slug}`,
  progressForUser: (userId: string) => `mux:wf_progress:${userId}:%`,
  bookmark: (userId: string, slug: string) => `mux:wf_bookmark:${userId}:${slug}`,
  bookmarkForUser: (userId: string) => `mux:wf_bookmark:${userId}:%`,
  feedback: (slug: string, userId: string) => `mux:wf_feedback:${slug}:${userId}`,
  feedbackForVideo: (slug: string) => `mux:wf_feedback:${slug}:%`,
  feedbackAll: 'mux:wf_feedback:%',
  event: (id: string) => `mux:wf_event:${id}`,
  eventAll: 'mux:wf_event:%',
  health: (slug: string) => `mux:wf_health:${slug}`,
  healthAll: 'mux:wf_health:%',
} as const

// ---------------------------------------------------------------------------
// Playback progress
// ---------------------------------------------------------------------------

const MIN_DELTA_SECONDS = 5 // don't write when barely advanced
const MIN_POSITION_TO_PERSIST = 10 // below 10s playback is meaningless noise

export async function saveProgress(
  userId: string,
  slug: string,
  positionSeconds: number,
  durationSeconds: number,
): Promise<PlaybackProgress> {
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new Error('Invalid video slug.')
  if (!Number.isFinite(positionSeconds) || positionSeconds < 0) positionSeconds = 0
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) durationSeconds = 0

  const prev = await kvRead<PlaybackProgress>(K.progress(userId, slug))
  const pos = Math.round(positionSeconds)
  const dur = Math.round(durationSeconds) || (prev?.durationSeconds ?? 0)

  // Skip meaningless writes: barely started, or barely advanced.
  if (!prev && pos < MIN_POSITION_TO_PERSIST) {
    return prev ?? emptyProgress(userId, slug)
  }
  if (prev && pos - prev.positionSeconds < MIN_DELTA_SECONDS && pos < dur * 0.995) {
    return prev
  }

  const effDur = dur || (pos > 0 ? pos : 0)
  const nearEnd = effDur > 0 && pos >= effDur - Math.max(3, effDur * 0.02)
  const completionPct = effDur > 0 ? Math.min(100, Math.round((pos / effDur) * 100)) : 0
  const completed = prev?.completed || (nearEnd && completionPct >= 90)

  const row: PlaybackProgress = {
    videoSlug: slug,
    userId,
    positionSeconds: pos,
    durationSeconds: dur,
    completionPct,
    completed,
    startedAt: prev?.startedAt ?? nowIso(),
    updatedAt: nowIso(),
  }
  await kvWrite(K.progress(userId, slug), row as unknown as Record<string, unknown>)
  return row
}

/** Reset position (Start Again) — keeps the historical row, rewinds it. */
export async function resetProgress(userId: string, slug: string): Promise<PlaybackProgress | null> {
  const prev = await kvRead<PlaybackProgress>(K.progress(userId, slug))
  if (!prev) return null
  const row: PlaybackProgress = { ...prev, positionSeconds: 0, completionPct: 0, completed: false, updatedAt: nowIso() }
  await kvWrite(K.progress(userId, slug), row as unknown as Record<string, unknown>)
  return row
}

export async function getProgress(userId: string, slug: string): Promise<PlaybackProgress | null> {
  return kvRead<PlaybackProgress>(K.progress(userId, slug))
}

/** All progress rows for one user (cross-device resume + stats). */
export async function listProgressForUser(userId: string): Promise<PlaybackProgress[]> {
  const rows = await kvList<PlaybackProgress>(K.progressForUser(userId), 500)
  return rows.map((r) => r.data).filter((p) => p && p.videoSlug)
}

function emptyProgress(userId: string, slug: string): PlaybackProgress {
  return {
    videoSlug: slug,
    userId,
    positionSeconds: 0,
    durationSeconds: 0,
    completionPct: 0,
    completed: false,
    startedAt: null,
    updatedAt: nowIso(),
  }
}

// ---------------------------------------------------------------------------
// Bookmarks (Save for Later)
// ---------------------------------------------------------------------------

export async function toggleBookmark(userId: string, slug: string): Promise<{ saved: boolean }> {
  const key = K.bookmark(userId, slug)
  const existing = await kvRead<SavedTutorial>(key)
  if (existing) {
    await kvDelete(key)
    return { saved: false }
  }
  const row: SavedTutorial = { videoSlug: slug, userId, savedAt: nowIso() }
  await kvWrite(key, row as unknown as Record<string, unknown>)
  return { saved: true }
}

export async function listBookmarks(userId: string): Promise<SavedTutorial[]> {
  const rows = await kvList<SavedTutorial>(K.bookmarkForUser(userId), 500)
  return rows.map((r) => r.data).filter((b) => b && b.videoSlug)
}

export async function isBookmarked(userId: string, slug: string): Promise<boolean> {
  return (await kvRead<SavedTutorial>(K.bookmark(userId, slug))) !== null
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export async function saveFeedback(
  slug: string,
  userId: string,
  rating: FeedbackRating,
  message: string,
): Promise<TutorialFeedback> {
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new Error('Invalid video slug.')
  const clean = rating === 'yes' || rating === 'partial' || rating === 'help' ? rating : 'help'
  const row: TutorialFeedback = {
    videoSlug: slug,
    userId,
    rating: clean,
    message: (message ?? '').trim().slice(0, 800),
    createdAt: nowIso(),
  }
  // One row per user+video — re-submitting updates (prevents duplicates).
  await kvWrite(K.feedback(slug, userId), row as unknown as Record<string, unknown>)
  return row
}

export async function listFeedbackForVideo(slug: string): Promise<TutorialFeedback[]> {
  const rows = await kvList<TutorialFeedback>(K.feedbackForVideo(slug), 200)
  return rows.map((r) => r.data).filter((f) => f && f.videoSlug)
}

export async function listAllFeedback(): Promise<TutorialFeedback[]> {
  const rows = await kvList<TutorialFeedback>(K.feedbackAll, 1000)
  return rows.map((r) => r.data).filter((f) => f && f.videoSlug)
}

// ---------------------------------------------------------------------------
// Analytics events (privacy-conscious)
// ---------------------------------------------------------------------------

const MAX_EVENTS = 2000 // kvList cap — bounded memory on aggregation

export async function recordWatchEvent(input: {
  videoSlug: string
  userId: string | null
  viewerKey: string
  kind: WatchEventKind
  positionSeconds: number
  durationSeconds: number
  playbackSource: 'youtube' | VideoProvider
  errorDetail?: string | null
}): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(input.videoSlug)) return
  if (!/^(u:[0-9a-f-]{36}|a:[0-9a-f]{24})$/.test(input.viewerKey)) return
  const row: WatchEvent = {
    id: freshId(),
    videoSlug: input.videoSlug,
    userId: input.userId,
    viewerKey: input.viewerKey,
    kind: input.kind,
    positionSeconds: Math.max(0, Math.round(input.positionSeconds || 0)),
    durationSeconds: Math.max(0, Math.round(input.durationSeconds || 0)),
    playbackSource: input.playbackSource,
    errorDetail: (input.errorDetail ?? null) || null,
    createdAt: nowIso(),
  }
  await kvWrite(K.event(row.id), row as unknown as Record<string, unknown>)
}

/** All events in a time window (oldest first). */
export async function listWatchEvents(sinceMs: number | null): Promise<WatchEvent[]> {
  const rows = await kvList<WatchEvent>(K.eventAll, MAX_EVENTS)
  const out = rows
    .map((r) => r.data)
    .filter((e) => e && e.videoSlug && e.kind)
    .filter((e) => sinceMs === null || Date.parse(e.createdAt) >= sinceMs)
  out.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  return out
}

// ---------------------------------------------------------------------------
// Video health
// ---------------------------------------------------------------------------

export async function saveHealth(
  slug: string,
  source: TutorialSource | null,
  state: VideoHealthRow['state'],
  errorDetail: string | null,
  checkedBy: 'auto' | 'manual',
): Promise<VideoHealthRow> {
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new Error('Invalid video slug.')
  const row: VideoHealthRow = {
    videoSlug: slug,
    source: normalizeSource(source),
    state,
    errorDetail,
    lastCheckedAt: nowIso(),
    checkedBy,
  }
  await kvWrite(K.health(slug), row as unknown as Record<string, unknown>)
  return row
}

export async function getHealth(slug: string): Promise<VideoHealthRow | null> {
  return kvRead<VideoHealthRow>(K.health(slug))
}

export async function listHealth(): Promise<VideoHealthRow[]> {
  const rows = await kvList<VideoHealthRow>(K.healthAll, 500)
  return rows.map((r) => r.data).filter((h) => h && h.videoSlug)
}
