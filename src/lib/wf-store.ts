import { KV, kvRead, kvList, kvWrite, kvDelete } from './feature-store'
import { freshId, nowIso } from '@/lib/supabase'
import { parseYouTubeUrl } from '@/lib/youtube'
import { parseSocialVideo } from '@/lib/social-video'
import { normalizeSource, type TutorialSource } from '@/lib/video-hosting'

/**
 * Website Features & Video Learning Hub domain store.
 *
 * Hybrid video model (spec §8): every tutorial has ONE active source — a
 * YouTube link, another recognized video-platform URL, a direct media file,
 * or a directly-hosted provider video (Bunny Stream / Cloudflare Stream).
 * Legacy `youtubeUrl`/`videoId` fields remain for backward compatibility;
 * `source` is additive and normalized at read time.
 *
 * Artwork model (spec §5.5): `artworkIcon` (admin-selected icon key),
 * `artworkUrl` (admin-uploaded custom image). Priority at render time:
 * custom image > selected icon > automatic smart icon > default.
 *
 * Data model:
 *   mux:wf_cat:<slug>   → { id, name, slug, description, icon, displayOrder,
 *                          isPublished, createdAt, updatedAt }
 *   mux:wf_video:<slug> → { id, title, slug, youtubeUrl, videoId,
 *                          shortDescription, fullDescription,
 *                          supporting: { steps[], notes[], links[] },
 *                          chapters: [{title, timestamp}],
 *                          categorySlug, thumbnailUrl, creatorName,
 *                          creatorLogoUrl, durationText, isFeatured,
 *                          status, displayOrder, createdBy, createdAt,
 *                          updatedAt,
 *                          — v1.3 additive fields (all optional; older rows
 *                            render exactly as before):
 *                          source?, artworkIcon?, artworkUrl?, featureName?,
 *                          tags?, relatedSlugs?, publishAt?, subtitles? }
 *   mux:wf_view:<videoSlug>:<viewerKey> → { count, firstAt, lastAt }
 *   mux:wf_settings     → { featuredSlug?: string }
 */

export type WfChapter = { title: string; timestamp: string }
export type WfStep = { title: string; body: string }
export type WfLink = { label: string; url: string }

/** Hosted-video subtitle track (VTT URL after server-side conversion). */
export type WfSubtitle = {
  label: string
  /** 'ur' | 'en' | free 2-char code — display order, default first. */
  lang: string
  url: string
  isDefault?: boolean
}

export type WfSupporting = {
  steps?: WfStep[]
  notes?: string[]
  links?: WfLink[]
}

export type WfVideo = {
  id: string
  title: string
  slug: string
  youtubeUrl: string
  videoId: string
  shortDescription: string
  fullDescription: string
  supporting: WfSupporting
  chapters: WfChapter[]
  categorySlug: string | null
  thumbnailUrl: string | null
  creatorName: string | null
  creatorLogoUrl: string | null
  durationText: string | null
  isFeatured: boolean
  status: 'published' | 'draft'
  displayOrder: number
  createdBy: string
  createdAt: string
  updatedAt: string
  // ---- v1.3 additive (optional so pre-upgrade rows stay valid) ----
  source?: TutorialSource | null
  artworkIcon?: string | null
  artworkUrl?: string | null
  featureName?: string | null
  tags?: string[]
  relatedSlugs?: string[]
  /** Future publication time (scheduled). ISO string. */
  publishAt?: string | null
  subtitles?: WfSubtitle[]
}

export type WfCategory = {
  id: string
  name: string
  slug: string
  description: string
  icon: string | null
  displayOrder: number
  isPublished: boolean
  createdAt: string
  updatedAt: string
}

export type WfSettings = { featuredSlug: string | null }
export type WfViewRow = { count: number; firstAt: string; lastAt: string }

const MAX_TITLE = 120
const MAX_SHORT = 200
const MAX_FULL = 6000
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// ---------------------------------------------------------------------------
// Slug helpers
// ---------------------------------------------------------------------------

export function wfSlugify(text: string): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
  return base || `video-${Date.now().toString(36)}`
}

async function slugTaken(slug: string, exceptSection?: string): Promise<boolean> {
  const existing = await kvRead<WfVideo>(KV.wfVideo(slug))
  return !!existing && KV.wfVideo(slug) !== exceptSection
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

const WF_ICONS = new Set([
  'rocket', 'message-circle', 'briefcase', 'compass', 'shopping-cart',
  'user', 'newspaper', 'settings', 'search', 'lightbulb', 'users', 'video',
  'star', 'book-open', 'smartphone', 'help-circle', 'shield', 'zap',
])

export function wfIconAllowed(icon: string | null | undefined): boolean {
  return !icon || typeof icon === 'string' && WF_ICONS.has(icon)
}

export type WfCategoryInput = {
  name: string
  description?: string
  icon?: string | null
  displayOrder?: number
  isPublished?: boolean
}

export type WfCategoryResult = { ok: true; category: WfCategory } | { ok: false; error: string }

export async function buildWfCategory(input: WfCategoryInput, existing?: WfCategory): Promise<WfCategoryResult> {
  const name = input.name.trim().slice(0, 60)
  if (name.length < 2) return { ok: false, error: 'Category name must be at least 2 characters.' }
  const slug = wfSlugify(name)
  const description = (input.description ?? '').trim().slice(0, 300)
  if (!wfIconAllowed(input.icon)) return { ok: false, error: 'Unsupported icon.' }
  const now = nowIso()
  return {
    ok: true,
    category: {
      id: existing?.id ?? freshId(),
      name,
      slug,
      description,
      icon: input.icon?.trim() || null,
      displayOrder: typeof input.displayOrder === 'number' ? Math.min(999, Math.max(0, Math.round(input.displayOrder))) : 0,
      isPublished: input.isPublished !== false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    },
  }
}

export async function saveWfCategory(cat: WfCategory): Promise<void> {
  await kvWrite(KV.wfCategory(cat.slug), cat as unknown as Record<string, unknown>)
}

export async function getWfCategory(slug: string): Promise<WfCategory | null> {
  return kvRead<WfCategory>(KV.wfCategory(slug))
}

export async function deleteWfCategory(slug: string): Promise<void> {
  await kvDelete(KV.wfCategory(slug))
}

/** All categories sorted for display (published first by displayOrder). */
export async function listWfCategories(): Promise<WfCategory[]> {
  const rows = await kvList<WfCategory>(KV.wfCategoryLike, 200)
  const seen = new Map<string, WfCategory>()
  for (const r of rows) {
    if (r.data && typeof r.data.slug === 'string' && !seen.has(r.data.slug)) seen.set(r.data.slug, r.data)
  }
  return [...seen.values()].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name),
  )
}

// ---------------------------------------------------------------------------
// Videos
// ---------------------------------------------------------------------------

export type WfVideoInput = {
  title: string
  youtubeUrl: string
  shortDescription?: string
  fullDescription?: string
  supporting?: WfSupporting
  chapters?: WfChapter[]
  categorySlug?: string | null
  thumbnailUrl?: string | null
  creatorName?: string | null
  creatorLogoUrl?: string | null
  durationText?: string | null
  isFeatured?: boolean
  status?: 'published' | 'draft'
  displayOrder?: number
  customSlug?: string | null
  // ---- v1.3 additive ----
  source?: unknown
  artworkIcon?: string | null
  artworkUrl?: string | null
  featureName?: string | null
  tags?: string[]
  relatedSlugs?: string[]
  publishAt?: string | null
  subtitles?: WfSubtitle[]
}

export type WfVideoResult = { ok: true; video: WfVideo } | { ok: false; error: string }

function sanitizeUrlOrNull(raw: string | null | undefined): string | null {
  if (!raw) return null
  const v = raw.trim()
  if (!v) return null
  if (!/^https?:\/\//i.test(v)) return null
  return v.slice(0, 2000)
}

/**
 * Validate + build a video record (pure). `existing` enables edit mode.
 *
 * v1.3: the YouTube URL stays the primary required input for YouTube-sourced
 * tutorials. When `input.source` is a hosted-provider source, the YouTube URL
 * requirement is waived (the legacy youtubeUrl/videoId fields are then kept
 * from `existing`, or blanked for new records) — normalization at read time
 * resolves the active source either way.
 */
export async function buildWfVideo(
  input: WfVideoInput,
  createdBy: string,
  existing?: WfVideo
): Promise<WfVideoResult> {
  const title = input.title.trim().slice(0, MAX_TITLE)
  if (title.length < 3) return { ok: false, error: 'Title must be at least 3 characters.' }

  const src = normalizeSource(input.source)
  const youtubeInput = input.youtubeUrl ?? ''
  const parsed = parseYouTubeUrl(youtubeInput)
  const parsedPlatform = parseSocialVideo(youtubeInput)
  if (!src && !parsed && !parsedPlatform) {
    return { ok: false, error: 'Enter a video URL from one of the supported platforms or attach a hosted video source.' }
  }
  // A newly pasted supported platform URL takes precedence over a previous
  // hosted or external source; an empty URL keeps the existing source active.
  if (src && parsed) {
    // Both present: prefer the newly validated YouTube URL (legacy behavior).
  }

  const shortDescription = (input.shortDescription ?? '').trim().slice(0, MAX_SHORT)
  const fullDescription = (input.fullDescription ?? '').trim().slice(0, MAX_FULL)

  const supporting: WfSupporting = {
    steps: (input.supporting?.steps ?? [])
      .slice(0, 20)
      .map((s) => ({ title: String(s.title ?? '').trim().slice(0, 120), body: String(s.body ?? '').trim().slice(0, 800) }))
      .filter((s) => s.title),
    notes: (input.supporting?.notes ?? []).slice(0, 20).map((n) => String(n ?? '').trim().slice(0, 400)).filter(Boolean),
    links: (input.supporting?.links ?? [])
      .slice(0, 10)
      .map((l) => ({ label: String(l.label ?? '').trim().slice(0, 80), url: String(l.url ?? '').trim().slice(0, 500) }))
      .filter((l) => l.label && /^https?:\/\//i.test(l.url)),
  }

  const chapters = (input.chapters ?? [])
    .slice(0, 30)
    .map((c) => ({ title: String(c.title ?? '').trim().slice(0, 120), timestamp: String(c.timestamp ?? '').trim().slice(0, 8) }))
    .filter((c) => c.title && /^\d{1,2}:\d{2}(:\d{2})?$/.test(c.timestamp))

  const categorySlug = input.categorySlug && SLUG_RE.test(input.categorySlug) ? input.categorySlug : null
  const thumbnailUrl = sanitizeUrlOrNull(input.thumbnailUrl)
  const creatorLogoUrl = sanitizeUrlOrNull(input.creatorLogoUrl)
  const creatorName = (input.creatorName ?? '').trim().slice(0, 80) || null
  const durationText = (input.durationText ?? '').trim().slice(0, 12) || null

  const now = nowIso()
  let slug = existing?.slug ?? ''
  if (input.customSlug && SLUG_RE.test(input.customSlug)) slug = input.customSlug
  if (!slug) slug = wfSlugify(title)
  if (await slugTaken(slug, existing ? KV.wfVideo(existing.slug) : undefined)) {
    slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`
  }

  // ---- v1.3 additive fields (validated; absent input → keep existing/none) --
  const artworkIcon = typeof input.artworkIcon === 'string' && /^[a-z0-9-]{2,30}$/.test(input.artworkIcon)
    ? input.artworkIcon
    : existing?.artworkIcon ?? null
  const artworkUrl = sanitizeUrlOrNull(input.artworkUrl ?? undefined) ?? (input.artworkUrl === '' ? null : existing?.artworkUrl ?? null)
  const featureName = (input.featureName ?? existing?.featureName ?? '').trim().slice(0, 80) || null
  const tags = (input.tags ?? existing?.tags ?? [])
    .map((t) => String(t ?? '').trim().toLowerCase().slice(0, 30))
    .filter(Boolean)
    .slice(0, 12)
  const relatedSlugs = (input.relatedSlugs ?? existing?.relatedSlugs ?? [])
    .map((s) => String(s ?? '').trim().slice(0, 80))
    .filter((s) => SLUG_RE.test(s))
    .filter((s) => s !== slug)
    .slice(0, 8)

  // publishAt: only meaningful for scheduled publishing. Accepts a future
  // ISO timestamp; past dates are rejected so scheduling can't silently
  // no-op (the flip happens server-side in the cron publisher).
  let publishAt: string | null = existing?.publishAt ?? null
  if (input.publishAt !== undefined) {
    const raw = String(input.publishAt ?? '').trim()
    if (!raw) {
      publishAt = null
    } else {
      const ts = Date.parse(raw)
      if (!Number.isNaN(ts) && ts > Date.now() - 60_000) {
        publishAt = new Date(ts).toISOString()
      } else if (!Number.isNaN(ts)) {
        return { ok: false, error: 'Scheduled publication time must be in the future.' }
      }
    }
  }

  // Subtitles: array of {label, lang, url, isDefault}; VTT URLs only.
  const subtitles = (input.subtitles ?? existing?.subtitles ?? [])
    .map((s) => ({
      label: String(s?.label ?? '').trim().slice(0, 40),
      lang: String(s?.lang ?? '').trim().toLowerCase().slice(0, 8),
      url: String(s?.url ?? '').trim(),
      isDefault: !!s?.isDefault,
    }))
    .filter((s) => s.label && s.url && /^https?:\/\//i.test(s.url))
    .slice(0, 6)
  if (subtitles.length > 0 && !subtitles.some((s) => s.isDefault)) subtitles[0].isDefault = true

  // Status: 'scheduled' is represented as status='draft' + publishAt (the
  // cron publisher flips draft→published at the time). Statuses stay
  // backward-compatible with every existing reader.
  const status: WfVideo['status'] = input.status === 'draft' ? 'draft' : 'published'

  // Legacy URL/ID fields remain populated from the active link where possible;
  // the additive `source` object stores the provider mode and embed URL.
  const externalSource = parsedPlatform && parsedPlatform.provider !== 'youtube'
    ? { kind: 'external' as const, provider: parsedPlatform.provider, platformName: parsedPlatform.platformName, mode: parsedPlatform.mode, url: parsedPlatform.url, embedUrl: parsedPlatform.embedUrl, videoId: parsedPlatform.videoId, aspectRatio: parsedPlatform.aspectRatio }
    : null
  const legacyYoutubeUrl = parsed?.watchUrl ?? parsedPlatform?.url ?? (src?.kind === 'youtube' ? src.watchUrl : (existing?.youtubeUrl ?? ''))
  const legacyVideoId = parsed?.videoId ?? parsedPlatform?.videoId ?? (src?.kind === 'youtube' ? src.videoId : (existing?.videoId ?? ''))

  return {
    ok: true,
    video: {
      id: existing?.id ?? freshId(),
      title,
      slug,
      youtubeUrl: legacyYoutubeUrl,
      videoId: legacyVideoId,
      shortDescription,
      fullDescription,
      supporting,
      chapters,
      categorySlug,
      thumbnailUrl,
      creatorName,
      creatorLogoUrl,
      durationText,
      isFeatured: !!input.isFeatured,
      status,
      displayOrder: typeof input.displayOrder === 'number' ? Math.min(999, Math.max(0, Math.round(input.displayOrder))) : 0,
      createdBy: existing?.createdBy ?? createdBy,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      // v1.3 additive:
      source: parsed ? { kind: 'youtube', videoId: parsed.videoId, watchUrl: parsed.watchUrl } : (externalSource ?? src ?? (existing?.source ?? null)),
      artworkIcon,
      artworkUrl,
      featureName,
      tags,
      relatedSlugs,
      publishAt,
      subtitles,
    },
  }
}

export async function saveWfVideo(video: WfVideo): Promise<void> {
  // A different slug on edit leaves the old row behind — clean it up.
  const current = await kvRead<WfVideo>(KV.wfVideo(video.slug))
  if (!current && video.id) {
    // find any row with this id to detect a rename
    const all = await kvList<WfVideo>(KV.wfVideoLike, 500)
    const old = all.find((r) => r.data.id === video.id && r.section !== KV.wfVideo(video.slug))
    if (old) await kvDelete(old.section)
  }
  await kvWrite(KV.wfVideo(video.slug), video as unknown as Record<string, unknown>)
}

export async function getWfVideo(slug: string): Promise<WfVideo | null> {
  return kvRead<WfVideo>(KV.wfVideo(slug))
}

export async function getWfVideoById(id: string): Promise<WfVideo | null> {
  const all = await kvList<WfVideo>(KV.wfVideoLike, 500)
  const hit = all.find((r) => r.data?.id === id)
  return hit ? hit.data : null
}

export async function deleteWfVideo(slug: string): Promise<void> {
  await kvDelete(KV.wfVideo(slug))
}

/** Distinct slugs → newest row wins (defensive vs duplicate sections). */
async function distinctVideos(): Promise<Map<string, WfVideo>> {
  const rows = await kvList<WfVideo>(KV.wfVideoLike, 500)
  const seen = new Map<string, WfVideo>()
  for (const r of rows) {
    if (r.data && typeof r.data.slug === 'string' && !seen.has(r.data.slug)) seen.set(r.data.slug, r.data)
  }
  return seen
}

/** Published videos, display order (featured first, then displayOrder, then newest).
 *  Scheduled rows (status=draft + future publishAt) are NEVER public here —
 *  the server-side cron publisher flips them; until then they stay private. */
export async function listWfVideosPublished(): Promise<WfVideo[]> {
  const videos = [...(await distinctVideos()).values()]
    .filter((v) => v.status === 'published')
  return videos.sort(
    (a, b) =>
      Number(b.isFeatured) - Number(a.isFeatured) ||
      a.displayOrder - b.displayOrder ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt),
  )
}

/**
 * The ACTIVE source of a video: explicit `source` when present (v1.3+),
 * else derived from legacy youtubeUrl/videoId (every pre-upgrade record).
 * Never null for a saved record unless both are unusable.
 */
export function activeSourceOf(v: WfVideo): TutorialSource | null {
  const explicit = normalizeSource(v.source)
  if (explicit) return explicit
  const legacy = parseYouTubeUrl(v.youtubeUrl || '')
  if (legacy) return { kind: 'youtube', videoId: legacy.videoId, watchUrl: legacy.watchUrl }
  const platform = parseSocialVideo(v.youtubeUrl || '')
  if (platform && platform.provider !== 'youtube') {
    return { kind: 'external', provider: platform.provider, platformName: platform.platformName, mode: platform.mode, url: platform.url, embedUrl: platform.embedUrl, videoId: platform.videoId, aspectRatio: platform.aspectRatio }
  }
  if (v.videoId && /^[A-Za-z0-9_-]{11}$/.test(v.videoId)) {
    return { kind: 'youtube', videoId: v.videoId, watchUrl: `https://www.youtube.com/watch?v=${v.videoId}` }
  }
  return null
}

/** All videos (admin). */
export async function listWfVideosAll(): Promise<WfVideo[]> {
  return [...(await distinctVideos()).values()].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  )
}

/** Due scheduled tutorials (draft + publishAt ≤ now) — consumed by the cron publisher. */
export async function listDueScheduled(nowMs = Date.now()): Promise<WfVideo[]> {
  const rows = [...(await distinctVideos()).values()].filter(
    (v) =>
      v.status === 'draft' &&
      v.publishAt &&
      Date.parse(v.publishAt) <= nowMs &&
      Date.parse(v.publishAt) > nowMs - 7 * 24 * 60 * 60 * 1000, // sanity window
  )
  return rows
}

/** Flip a scheduled draft to published (publisher only — never the client). */
export async function publishScheduled(video: WfVideo): Promise<WfVideo> {
  const next: WfVideo = { ...video, status: 'published', publishAt: null, updatedAt: nowIso() }
  await saveWfVideo(next)
  return next
}

// ---------------------------------------------------------------------------
// Featured + analytics
// ---------------------------------------------------------------------------

export async function getWfSettings(): Promise<WfSettings> {
  const row = await kvRead<WfSettings>(KV.wfSettings)
  return { featuredSlug: row?.featuredSlug ?? null }
}

export async function setWfSettings(next: WfSettings): Promise<void> {
  await kvWrite(KV.wfSettings, { featuredSlug: next.featuredSlug ?? null })
}

const VIEW_KEY_RE = /^u:[0-9a-f-]{36}$|^a:[0-9a-f]{24}$/

/** Bump the page-view counter for a video (per viewer). */
export async function recordWfView(videoSlug: string, viewer: string | null, now = new Date()): Promise<void> {
  if (!viewer || !VIEW_KEY_RE.test(viewer)) return
  const section = KV.wfView(videoSlug, viewer)
  const existing = await kvRead<WfViewRow>(section)
  if (existing) {
    await kvWrite(section, { count: (existing.count ?? 1) + 1, firstAt: existing.firstAt ?? now.toISOString(), lastAt: now.toISOString() })
  } else {
    await kvWrite(section, { count: 1, firstAt: now.toISOString(), lastAt: now.toISOString() })
  }
}

/** Unique viewers + total page views for one video. */
export async function wfViewStats(videoSlug: string): Promise<{ unique: number; total: number }> {
  const rows = await kvList<WfViewRow>(KV.wfViewLikeForVideo(videoSlug), 500)
  let total = 0
  for (const r of rows) total += r.data?.count ?? 1
  return { unique: rows.length, total }
}

/** Aggregate view stats for every video (admin analytics). */
export async function wfAllViewStats(): Promise<Record<string, { unique: number; total: number }>> {
  const rows = await kvList<WfViewRow>('mux:wf_view:%', 1000)
  const out: Record<string, { unique: number; total: number }> = {}
  for (const r of rows) {
    // section: mux:wf_view:<slug>:<viewerKey>
    const rest = r.section.replace('mux:wf_view:', '')
    const idx = rest.lastIndexOf(':')
    if (idx <= 0) continue
    const slug = rest.slice(0, idx)
    if (!out[slug]) out[slug] = { unique: 0, total: 0 }
    out[slug].unique += 1
    out[slug].total += r.data?.count ?? 1
  }
  return out
}

// ---------------------------------------------------------------------------
// Default categories (seeded on first admin visit, admin-editable after)
// ---------------------------------------------------------------------------

export const DEFAULT_WF_CATEGORIES: Array<WfCategoryInput & { slug: string }> = [
  { name: 'Getting Started', slug: 'getting-started', description: 'First steps on Muxamil.co', icon: 'rocket', displayOrder: 1 },
  { name: 'Master Chat', slug: 'master-chat', description: 'Admin chat, DMs and voice notes', icon: 'message-circle', displayOrder: 2 },
  { name: 'Work Guideline', slug: 'work-guideline', description: 'Programs, tasks and payouts', icon: 'briefcase', displayOrder: 3 },
  { name: 'Projects & Explore', slug: 'projects-explore', description: 'Discover projects and content', icon: 'compass', displayOrder: 4 },
  { name: 'Muxamil Store', slug: 'muxamil-store', description: 'Products, checkout and orders', icon: 'shopping-cart', displayOrder: 5 },
  { name: 'Profile & Account', slug: 'profile-account', description: 'Your profile and security', icon: 'user', displayOrder: 6 },
  { name: 'Posts & Updates', slug: 'posts-updates', description: 'The official posts feed', icon: 'newspaper', displayOrder: 7 },
  { name: 'Website Tools', slug: 'website-tools', description: 'Search, bookmarks and filters', icon: 'settings', displayOrder: 8 },
  { name: 'Hidden Features', slug: 'hidden-features', description: 'Less-visible platform options', icon: 'search', displayOrder: 9 },
  { name: 'Tips & Tricks', slug: 'tips-tricks', description: 'Work faster on Muxamil.co', icon: 'lightbulb', displayOrder: 10 },
  { name: 'Communities', slug: 'communities', description: 'Verified creator communities', icon: 'users', displayOrder: 11 },
]

/** Insert the default category rows once (idempotent). */
export async function ensureDefaultWfCategories(): Promise<void> {
  for (const c of DEFAULT_WF_CATEGORIES) {
    if (!(await getWfCategory(c.slug))) {
      const built = await buildWfCategory(c)
      if (built.ok) await saveWfCategory(built.category)
    }
  }
}
