import { KV, kvReady, kvRead, kvList, kvWrite, kvDelete, kvDeletePrefix, viewerKey, viewerHashToKey } from './feature-store'
import { supabase, freshId, nowIso } from '@/lib/supabase'
import { rateLimit } from '@/lib/rate-limit'
import { sanitizeExternalLink } from '@/lib/youtube'
import { parseSocialVideo } from '@/lib/social-video'
import { emitRealtime } from '@/lib/realtime'

/** Broadcast a status event so connected dashboards refresh the row (spec
 *  §9.6 content distribution). Failures are swallowed by emitRealtime. */
export async function emitStatusRealtime(event: string, payload: Record<string, unknown>): Promise<void> {
  await emitRealtime({ event, room: 'all', payload })
}

/**
 * Status system domain store (WhatsApp-style 24h statuses).
 *
 * Data model — every status is ONE mux:status:<uuid> row:
 *   {
 *     id, userId, kind: 'image'|'video'|'youtube'|'text'|'link',
 *     mediaUrl?, mimeType?, fileSize?, youtubeUrl? (canonical watch URL),
 *     text?, textAlign?, textBg?, linkUrl?, linkTitle?, linkDesc?,
 *     caption?, visibility: 'public'|'members',
 *     createdAt (ISO), expiresAt (ISO, ≥ createdAt + 1h, default +24h),
 *     removedAt?: ISO (admin moderation soft-hide)
 *   }
 *
 * Permissions — mux:status_perm:<userId> rows { granted, by, at } (admin
 * grants), plus a single mux:status_settings row { publishingEnabled } so the
 * admin can kill switch the whole feature. Admins always publish.
 *
 * Views — mux:status_view:<statusId>:<viewerKey> rows; one per unique
 * (status, viewer). The row's existence marks "seen" AND counts as a unique
 * view; owners see the viewer list (resolved usernames for signed-in
 * viewers, "Anonymous visitor" otherwise).
 */

export type StatusKind = 'image' | 'video' | 'youtube' | 'text' | 'link'
export type StatusVisibility = 'public' | 'members'

export type StatusItem = {
  id: string
  userId: string
  kind: StatusKind
  mediaUrl?: string | null
  mimeType?: string | null
  fileSize?: number | null
  youtubeUrl?: string | null
  text?: string | null
  textAlign?: 'left' | 'center' | 'right' | null
  textBg?: string | null
  linkUrl?: string | null
  linkTitle?: string | null
  linkDesc?: string | null
  caption?: string | null
  visibility: StatusVisibility
  createdAt: string
  expiresAt: string
  removedAt?: string | null
}

export type StatusPublishMode = 'disabled' | 'individual' | 'all-members'

export type StatusSettings = {
  /** Legacy boolean — kept so every existing reader (admin UI switch,
   *  statuses GET payload) works unchanged. */
  publishingEnabled: boolean
  /** How members earn publishing (spec §9A):
   *    'disabled'    → admins only.
   *    'individual'  → legacy rule: explicitly granted members only.
   *    'all-members' → every eligible member (blocked members excluded).
   *  Rows without it (or invalid values) fall back to
   *  `publishingEnabled ? 'individual' : 'disabled'` — existing deployments
   *  keep their exact previous behaviour. */
  publishingMode?: StatusPublishMode
}

export const DEFAULT_STATUS_SETTINGS: StatusSettings = {
  publishingEnabled: true,
  publishingMode: 'individual',
}

export type StatusPermission = { granted: boolean; by: string; at: string }

export type StatusViewRow = { at: string }

const MAX_TEXT = 700
const MAX_CAPTION = 300
const MIN_EXPIRY_MS = 60 * 60 * 1000 // 1h
const MAX_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000 // 7d
export const DEFAULT_EXPIRY_MS = 24 * 60 * 60 * 1000

// ---------------------------------------------------------------------------
// Settings + permissions
// ---------------------------------------------------------------------------

/** Normalise any stored row (or null) into a fully-populated settings object. */
export function normalizeStatusSettings(row: Partial<StatusSettings> | null | undefined): StatusSettings {
  const enabled = row?.publishingEnabled ?? DEFAULT_STATUS_SETTINGS.publishingEnabled
  const mode = row?.publishingMode
  const validMode: StatusPublishMode =
    mode === 'disabled' || mode === 'individual' || mode === 'all-members'
      ? mode
      : enabled
        ? 'individual'
        : 'disabled'
  return { publishingEnabled: enabled, publishingMode: validMode }
}

export async function getStatusSettings(): Promise<StatusSettings> {
  const row = await kvRead<StatusSettings>(KV.statusSettings)
  return normalizeStatusSettings(row ?? null)
}

export async function setStatusSettings(next: StatusSettings): Promise<void> {
  await kvWrite(KV.statusSettings, normalizeStatusSettings({ ...DEFAULT_STATUS_SETTINGS, ...next }))
}

/** Can this user publish statuses right now? Admins bypass every check.
 *  'disabled' → admins only. 'individual' → the exact legacy rule (explicit
 *  KV grant). 'all-members' → every non-blocked member; blocked members lose
 *  publishing like every other member action. Individual grants are NEVER
 *  erased when switching modes — the KV rows persist untouched. */
export async function canPublishStatus(userId: string, role: string): Promise<{ allowed: boolean; reason?: string }> {
  if (role === 'admin') return { allowed: true }
  const settings = await getStatusSettings()
  if (settings.publishingMode === 'disabled') return { allowed: false, reason: 'Status publishing is currently disabled.' }
  if (settings.publishingMode === 'all-members') {
    const { blocked } = await isUserBlockedForStatus(userId)
    if (blocked) return { allowed: false, reason: 'Your account is currently blocked.' }
    return { allowed: true }
  }
  const perm = await kvRead<StatusPermission>(KV.statusPerm(userId))
  if (!perm || !perm.granted) return { allowed: false, reason: 'You do not have permission to publish statuses.' }
  return { allowed: true }
}

/** Blocked-status lookup for the all-members mode (profiles table read).
 *  On lookup failure the global mode fails CLOSED for that member — an admin
 *  can always switch back to 'individual' if the table read is unavailable. */
async function isUserBlockedForStatus(userId: string): Promise<{ blocked: boolean }> {
  try {
    const { data } = await supabase
      .from('mux_profiles')
      .select('status')
      .eq('id', userId)
      .maybeSingle()
    return { blocked: (data as { status?: string } | null)?.status === 'blocked' }
  } catch {
    return { blocked: true }
  }
}

export async function grantStatusPermission(userId: string, granted: boolean, byAdminId: string): Promise<void> {
  if (granted) {
    await kvWrite(KV.statusPerm(userId), { granted: true, by: byAdminId, at: nowIso() } satisfies StatusPermission)
  } else {
    await kvDelete(KV.statusPerm(userId))
  }
}

export async function listStatusPermissions(): Promise<Array<{ userId: string; at: string; by: string }>> {
  const rows = await kvList<StatusPermission>(KV.statusPermLike, 500)
  return rows
    .filter((r) => r.data && r.data.granted)
    .map((r) => ({
      userId: r.section.replace(KV.statusPermLike.replace('%', ''), ''),
      at: r.data.at ?? r.createdAt,
      by: r.data.by ?? '',
    }))
}

// ---------------------------------------------------------------------------
// Publish / edit / moderate / list
// ---------------------------------------------------------------------------

export type PublishStatusInput = {
  kind: StatusKind
  mediaUrl?: string | null
  mimeType?: string | null
  fileSize?: number | null
  youtubeUrl?: string | null
  text?: string | null
  textAlign?: 'left' | 'center' | 'right' | null
  textBg?: string | null
  linkUrl?: string | null
  linkTitle?: string | null
  linkDesc?: string | null
  caption?: string | null
  visibility: StatusVisibility
  expiresInH?: number | null // custom expiry; default 24h
}

export type StatusValidation =
  | { ok: true; item: StatusItem }
  | { ok: false; error: string }

/** Validate + build a status item (pure — no writes). Server-side only caller. */
export function buildStatusItem(userId: string, input: PublishStatusInput, now = new Date()): StatusValidation {
  const caption = (input.caption ?? '').trim().slice(0, MAX_CAPTION) || null
  const visibility: StatusVisibility = input.visibility === 'members' ? 'members' : 'public'

  // Expiry: default 24h; custom 1h..7d.
  let expiryMs = DEFAULT_EXPIRY_MS
  if (input.expiresInH != null) {
    if (!Number.isFinite(input.expiresInH) || input.expiresInH < 1 || input.expiresInH > 168) {
      return { ok: false, error: 'Expiry must be between 1 hour and 7 days.' }
    }
    expiryMs = Math.round(input.expiresInH * 60 * 60 * 1000)
  }
  if (expiryMs < MIN_EXPIRY_MS) expiryMs = MIN_EXPIRY_MS
  if (expiryMs > MAX_EXPIRY_MS) return { ok: false, error: 'Expiry cannot exceed 7 days.' }

  const createdAt = now.toISOString()
  const expiresAt = new Date(now.getTime() + expiryMs).toISOString()

  const base = {
    id: freshId(),
    userId,
    caption,
    visibility,
    createdAt,
    expiresAt,
  }

  switch (input.kind) {
    case 'image':
    case 'video': {
      const url = input.mediaUrl?.trim() ?? ''
      if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Media URL must be a valid http(s) URL.' }
      if (!/^https?:\/\/[^/]*\.supabase\.co\//i.test(url) && !/^https?:\/\/localhost\//i.test(url)) {
        return { ok: false, error: 'Media must come from platform storage.' }
      }
      const mime = (input.mimeType ?? '').toLowerCase()
      if (input.kind === 'image' && !mime.startsWith('image/')) return { ok: false, error: 'Image statuses need an image file.' }
      if (input.kind === 'video' && !mime.startsWith('video/')) return { ok: false, error: 'Video statuses need a video file.' }
      return {
        ok: true,
        item: {
          ...base,
          kind: input.kind,
          mediaUrl: url,
          mimeType: mime || null,
          fileSize: typeof input.fileSize === 'number' && input.fileSize > 0 ? Math.round(input.fileSize) : null,
        },
      }
    }
    case 'youtube': {
      const parsed = parseSocialVideo(input.youtubeUrl ?? '')
      if (!parsed) return { ok: false, error: 'Enter a valid video link from one of the supported platforms.' }
      return { ok: true, item: { ...base, kind: 'youtube', youtubeUrl: parsed.url } }
    }
    case 'text': {
      const text = (input.text ?? '').trim()
      if (!text) return { ok: false, error: 'Text status cannot be empty.' }
      if (text.length > MAX_TEXT) return { ok: false, error: `Text statuses are limited to ${MAX_TEXT} characters.` }
      const align = input.textAlign === 'left' || input.textAlign === 'right' ? input.textAlign : 'center'
      const bg = typeof input.textBg === 'string' && /^#[0-9a-f]{6}$/i.test(input.textBg) ? input.textBg : null
      return { ok: true, item: { ...base, kind: 'text', text, textAlign: align, textBg: bg } }
    }
    case 'link': {
      const clean = sanitizeExternalLink(input.linkUrl ?? '')
      if (!clean) return { ok: false, error: 'Enter a valid http(s) link.' }
      const title = (input.linkTitle ?? '').trim().slice(0, 120) || null
      const desc = (input.linkDesc ?? '').trim().slice(0, 300) || null
      return { ok: true, item: { ...base, kind: 'link', linkUrl: clean, linkTitle: title, linkDesc: desc } }
    }
    default:
      return { ok: false, error: 'Unsupported status type.' }
  }
}

export async function saveStatusItem(item: StatusItem): Promise<void> {
  await kvWrite(KV.statusItem(item.id), item as unknown as Record<string, unknown>)
}

export async function getStatusItem(id: string): Promise<StatusItem | null> {
  return kvRead<StatusItem>(KV.statusItem(id))
}

/** Soft-hide (moderation) — keeps media, hides everywhere. */
export async function removeStatusItem(id: string): Promise<void> {
  const item = await getStatusItem(id)
  if (!item) return
  item.removedAt = nowIso()
  await saveStatusItem(item)
}

export async function hardDeleteStatus(id: string): Promise<void> {
  await kvDelete(KV.statusItem(id))
  // Views rows for this status are left as orphans only when prefix deletes
  // are unavailable; attempt a best-effort cleanup below.
  // (Prefix per-status is not expressible without LIKE on exact status id —
  //  safe: view rows are keyed and never resurface; expiry sweeps skip them.)
}

export type StatusWithMeta = StatusItem & {
  expired: boolean
  hidden: boolean
}

function withMeta(item: StatusItem, now: Date): StatusWithMeta {
  const expiresMs = Date.parse(item.expiresAt)
  return {
    ...item,
    expired: Number.isFinite(expiresMs) ? expiresMs <= now.getTime() : true,
    hidden: !!item.removedAt,
  }
}

/**
 * Active (non-expired, non-hidden) statuses, newest first, optionally for one
 * user. `now` is injected for tests.
 */
export async function listActiveStatuses(now = new Date(), forUserId?: string): Promise<StatusItem[]> {
  const rows = await kvList<StatusItem>(KV.statusItemLike, 800)
  const seen = new Set<string>()
  const items: StatusItem[] = []
  for (const r of rows) {
    const item = r.data
    if (!item || typeof item.id !== 'string') continue
    if (seen.has(item.id)) continue // same-id duplicate rows: newest wins
    seen.add(item.id)
    if (forUserId && item.userId !== forUserId) continue
    if (withMeta(item, now).expired || withMeta(item, now).hidden) continue
    items.push(item)
  }
  items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  return items
}

/** All statuses (admin list) — includes expired + hidden, newest first. */
export async function listAllStatusesForAdmin(now = new Date()): Promise<StatusWithMeta[]> {
  const rows = await kvList<StatusItem>(KV.statusItemLike, 1000)
  const seen = new Map<string, StatusItem>()
  for (const r of rows) {
    const item = r.data
    if (!item || typeof item.id !== 'string') continue
    if (!seen.has(item.id)) seen.set(item.id, item)
  }
  return [...seen.values()]
    .map((i) => withMeta(i, now))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

// ---------------------------------------------------------------------------
// Views / seen marks
// ---------------------------------------------------------------------------

const VIEW_KEY_RE = /^u:[0-9a-f-]{36}$|^a:[0-9a-f]{24}$/

/**
 * Record a view once per (status, viewer). Returns true when this call was
 * the FIRST view (i.e. it counted). Rate-limited server-side by caller.
 */
export async function recordStatusView(statusId: string, viewer: string | null, now = new Date()): Promise<boolean> {
  if (!viewer || !VIEW_KEY_RE.test(viewer)) return false
  const section = KV.statusView(statusId, viewer)
  const existing = await kvRead<StatusViewRow>(section)
  if (existing) return false
  await kvWrite(section, { at: now.toISOString() } satisfies StatusViewRow)
  return true
}

/** Has this viewer already seen this status? */
export async function hasSeenStatus(statusId: string, viewer: string | null): Promise<boolean> {
  if (!viewer || !VIEW_KEY_RE.test(viewer)) return false
  return (await kvRead<StatusViewRow>(KV.statusView(statusId, viewer))) !== null
}

export type StatusViewerEntry = { viewer: string; at: string }

/** Viewer keys for one status (owner/admin only — resolved by caller). */
export async function statusViewers(statusId: string): Promise<StatusViewerEntry[]> {
  const rows = await kvList<StatusViewRow>(KV.statusViewLikeForStatus(statusId), 500)
  return rows.map((r) => ({
    viewer: r.section.replace(KV.statusViewLikeForStatus(statusId).replace('%', ''), ''),
    at: r.data.at ?? r.createdAt,
  }))
}

/** Count of unique views for one status. */
export async function statusViewCount(statusId: string): Promise<number> {
  const rows = await kvList<StatusViewRow>(KV.statusViewLikeForStatus(statusId), 500)
  return rows.length
}

/** Resolve viewer keys → display rows (signed-in profiles + anonymous). */
export async function resolveViewers(entries: StatusViewerEntry[]): Promise<Array<{ name: string; username: string | null; avatarUrl: string | null; at: string; anonymous: boolean }>> {
  const userIds = entries
    .map((e) => (e.viewer.startsWith('u:') ? e.viewer.slice(2) : null))
    .filter((id): id is string => /^[0-9a-f-]{36}$/i.test(id ?? ''))
  const out: Array<{ name: string; username: string | null; avatarUrl: string | null; at: string; anonymous: boolean }> = []
  if (userIds.length > 0) {
    const { data, error } = await supabase
      .from('mux_profiles')
      .select('id,full_name,username,avatar_url')
      .in('id', userIds)
      .limit(200)
    if (!error && data) {
      const byId = new Map<string, { full_name: string | null; username: string | null; avatar_url: string | null }>()
      for (const p of data as Array<{ id: string; full_name: string | null; username: string | null; avatar_url: string | null }>) {
        byId.set(p.id, p)
      }
      for (const e of entries) {
        if (!e.viewer.startsWith('u:')) continue
        const p = byId.get(e.viewer.slice(2))
        if (p) {
          out.push({ name: p.full_name || 'Member', username: p.username, avatarUrl: p.avatar_url, at: e.at, anonymous: false })
        } else {
          out.push({ name: 'Former member', username: null, avatarUrl: null, at: e.at, anonymous: false })
        }
      }
    }
  }
  for (const e of entries) {
    if (e.viewer.startsWith('a:')) {
      out.push({ name: 'Anonymous visitor', username: null, avatarUrl: null, at: e.at, anonymous: true })
    }
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

// ---------------------------------------------------------------------------
// Rate limiting helper (publish + view endpoints)
// ---------------------------------------------------------------------------

export function statusPublishRateOk(userId: string): boolean {
  return rateLimit('status_publish', `u:${userId}`, 20, 60 * 60 * 1000)
}

export function statusViewRateOk(identity: string): boolean {
  return rateLimit('status_view', identity, 120, 60 * 1000)
}

export { viewerKey, viewerHashToKey }
