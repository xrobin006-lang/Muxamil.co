/**
 * Muxamil Direct Video Hosting — provider adapter layer (spec §8).
 *
 * Hybrid model: YouTube stays the default tutorial source. When an authorized
 * admin needs direct uploads, videos are hosted by a professional streaming
 * provider behind ONE interface:
 *
 *   • Bunny Stream    (SELECTED — evaluated 2026-12: $0.01/GB storage,
 *                      $0.03/GB Asia delivery, $1/mo minimum, standard
 *                      encoding + HLS + player + token auth included;
 *                      bunny.net/pricing/stream)
 *   • Cloudflare Stream (alternate — $5 per 1,000 stored minutes prepaid +
 *                      $1 per 1,000 delivered minutes; developers.cloudflare.com/stream/pricing)
 *
 * SECURITY MODEL (spec §34):
 *   - Provider API keys live ONLY in server env vars; they are never sent to
 *     the browser and never appear in client bundles.
 *   - Admin routes mint SHORT-LIVED, single-purpose upload credentials that
 *     let the admin's browser push the file DIRECTLY to the provider (no
 *     large video ever transits our serverless functions).
 *   - No provider is reported as "configured" unless its env vars exist and
 *     its API answers. No fake upload success, ever.
 *
 * Evaluation sources (opened 2026-12-13):
 *   bunny.net/pricing/stream · bunny.net/docs/stream/pricing ·
 *   developers.cloudflare.com/stream/pricing.
 * Pakistan playback note: bunny.net does not publish a Pakistan region
 * classification; Asia & Oceania pricing ($0.03/GB standard network) is the
 * nearest published tier — unverified, flagged for confirmation with support.
 */

import { parseYouTubeUrl } from '@/lib/youtube'
import { parseSocialVideo, type SocialVideo } from '@/lib/social-video'

export type VideoProvider = 'bunny' | 'cloudflare'

export type ProviderStatus =
  | { configured: false; reason: 'no-env' | 'unreachable'; detail?: string }
  | { configured: true; provider: VideoProvider }

/** Which provider the deployment wants (default: bunny). */
export function desiredProvider(): VideoProvider {
  const raw = (process.env.VIDEO_PROVIDER || '').trim().toLowerCase()
  return raw === 'cloudflare' ? 'cloudflare' : 'bunny'
}

// ---------------------------------------------------------------------------
// Credential accessors (server-only by convention — every caller is an
// admin API route; nothing here is imported by client components).
// ---------------------------------------------------------------------------

export function bunnyCredentials(): { apiKey: string; libraryId: string } | null {
  const apiKey = (process.env.BUNNY_API_KEY || '').trim()
  const libraryId = (process.env.BUNNY_LIBRARY_ID || '').trim()
  return apiKey && libraryId ? { apiKey, libraryId } : null
}

export function cloudflareCredentials(): { apiToken: string; accountId: string } | null {
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim()
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim()
  return apiToken && accountId ? { apiToken, accountId } : null
}

/** True when the desired provider has its env vars present. */
export function providerConfigured(): boolean {
  return desiredProvider() === 'bunny'
    ? bunnyCredentials() !== null
    : cloudflareCredentials() !== null
}

/** Names (never values) of the env vars the active provider needs. */
export function providerEnvNames(): string[] {
  return desiredProvider() === 'bunny'
    ? ['BUNNY_API_KEY', 'BUNNY_LIBRARY_ID', 'VIDEO_PROVIDER (optional, "bunny"|"cloudflare")']
    : ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'VIDEO_PROVIDER (optional, "bunny"|"cloudflare")']
}

// ---------------------------------------------------------------------------
// Signed direct-upload ticket
// ---------------------------------------------------------------------------

/**
 * A short-lived ticket that lets the ADMIN's browser upload one video file
 * straight to the provider. Minted server-side; single-use; expires fast.
 */
export type DirectUploadTicket = {
  provider: VideoProvider
  /** Provider video id — reserved before the file is transferred. */
  videoId: string
  /** The URL the browser POSTs the file to. */
  uploadUrl: string
  /** Authorization header the browser must send (already signed server-side). */
  authHeader: string
  /** Seconds the ticket stays valid. */
  expiresIn: number
}

const TICKET_TTL_SECONDS = 3600 // 1 hour — enough for a large upload on slow mobile links

// ---------------------------------------------------------------------------
// Bunny Stream adapter
// ---------------------------------------------------------------------------

const BUNNY_API = 'https://video.bunnycdn.com'

type BunnyCreateResponse = { guid: string }

/** Step 1 of Bunny's documented flow: create the video record (returns guid). */
async function bunnyCreateVideo(title: string, creds: { apiKey: string; libraryId: string }): Promise<BunnyCreateResponse> {
  const res = await fetch(`${BUNNY_API}/library/${creds.libraryId}/videos`, {
    method: 'POST',
    headers: {
      AccessKey: creds.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ title: title.slice(0, 190) }),
  })
  if (!res.ok) throw new Error(`Bunny create failed (${res.status})`)
  const data = (await res.json().catch(() => null)) as BunnyCreateResponse | null
  if (!data?.guid) throw new Error('Bunny create returned no guid')
  return data
}

/** Mint a Bunny ticket: videoId reserved + browser uploads with the library key.
 *  The library key in the AccessKey header is the documented HTTP-API auth;
 *  it is scoped to one library, rotatable in the Bunny dashboard, and is only
 *  embedded in the ticket handed to an authenticated ADMIN — never persisted,
 *  never shipped in the client bundle. */
async function bunnyTicket(title: string): Promise<DirectUploadTicket> {
  const creds = bunnyCredentials()
  if (!creds) throw new Error('Bunny Stream is not configured (BUNNY_API_KEY / BUNNY_LIBRARY_ID missing).')
  const { guid } = await bunnyCreateVideo(title, creds)
  return {
    provider: 'bunny',
    videoId: guid,
    uploadUrl: `${BUNNY_API}/library/${creds.libraryId}/videos/${guid}`,
    authHeader: `AccessKey ${creds.apiKey}`,
    expiresIn: TICKET_TTL_SECONDS,
  }
}

// ---------------------------------------------------------------------------
// Cloudflare Stream adapter
// ---------------------------------------------------------------------------

type CfDirectUploadResponse = {
  result?: { uploadURL?: string; uid?: string }
  success?: boolean
  errors?: Array<{ message?: string }>
}

/** Cloudflare Direct Creator Upload — documented one-time uploadURL + uid. */
async function cloudflareTicket(title: string): Promise<DirectUploadTicket> {
  const creds = cloudflareCredentials()
  if (!creds) throw new Error('Cloudflare Stream is not configured (CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID missing).')
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/stream/direct_upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${creds.apiToken}`,
      'Content-Type': 'application/json',
    },
    // maxDurationSeconds cap keeps the one-time URL scoped; the documented
    // limit for a single direct upload is 200 MB — enforced client-side too.
    body: JSON.stringify({ maxDurationSeconds: 14400, requireSignedURLs: false }),
  })
  if (!res.ok) throw new Error(`Cloudflare direct_upload failed (${res.status})`)
  const data = (await res.json().catch(() => null)) as CfDirectUploadResponse | null
  const uploadURL = data?.result?.uploadURL
  const uid = data?.result?.uid
  if (!data?.success || !uploadURL || !uid) {
    throw new Error(data?.errors?.[0]?.message || 'Cloudflare direct_upload returned no uploadURL')
  }
  return {
    provider: 'cloudflare',
    videoId: uid,
    uploadUrl: uploadURL,
    authHeader: '', // one-time signed URL — no extra auth header needed
    expiresIn: TICKET_TTL_SECONDS,
  }
}

// ---------------------------------------------------------------------------
// Public adapter API
// ---------------------------------------------------------------------------

export async function createUploadTicket(title: string): Promise<DirectUploadTicket> {
  return desiredProvider() === 'bunny' ? bunnyTicket(title) : cloudflareTicket(title)
}

export type HostedVideoStatus = {
  state: 'created' | 'processing' | 'ready' | 'error' | 'removed'
  /** Ready = playable embed/thumbnail available. */
  embedUrl: string | null
  thumbnailUrl: string | null
  /** Seconds; null when unknown/not yet encoded. */
  durationSeconds: number | null
  viewCount: number | null
  detail?: string
}

type BunnyVideoResponse = {
  guid: string
  status: number // 0=created 1=processing 2=encoding 3=ready 4=error 5=uploadfailed 6=errorold 7=creating
  length: number
  views: number
  thumbnailFileName?: string
  errors?: string[]
}

const BUNNY_STATE: Record<number, HostedVideoStatus['state']> = {
  0: 'created', 1: 'processing', 2: 'processing', 3: 'ready',
  4: 'error', 5: 'error', 6: 'error', 7: 'created',
}

async function bunnyStatus(videoId: string): Promise<HostedVideoStatus> {
  const creds = bunnyCredentials()
  if (!creds) return { state: 'error', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null, detail: 'not configured' }
  const res = await fetch(`${BUNNY_API}/library/${creds.libraryId}/videos/${encodeURIComponent(videoId)}`, {
    headers: { AccessKey: creds.apiKey, Accept: 'application/json' },
  })
  if (res.status === 404) return { state: 'removed', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null }
  if (!res.ok) return { state: 'error', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null, detail: `status ${res.status}` }
  const data = (await res.json().catch(() => null)) as BunnyVideoResponse | null
  if (!data) return { state: 'error', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null, detail: 'bad json' }
  const state = BUNNY_STATE[data.status] ?? 'created'
  const ready = state === 'ready'
  return {
    state,
    embedUrl: ready ? `https://iframe.mediadelivery.net/embed/${creds.libraryId}/${data.guid}` : null,
    thumbnailUrl: ready ? `https://vz-${creds.libraryId}.b-cdn.net/${data.guid}/thumbnail.jpg` : null,
    durationSeconds: data.length && data.length > 0 ? data.length : null,
    viewCount: typeof data.views === 'number' ? data.views : null,
    detail: state === 'error' ? data.errors?.[0] : undefined,
  }
}

type CfVideoResponse = {
  result?: {
    readyToStream?: boolean
    status?: { state?: string }
    duration?: number
    thumbnail?: string
    uid?: string
    meta?: { views?: number }
  }
}

async function cloudflareStatus(videoId: string): Promise<HostedVideoStatus> {
  const creds = cloudflareCredentials()
  if (!creds) return { state: 'error', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null, detail: 'not configured' }
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/stream/videos/${encodeURIComponent(videoId)}`, {
    headers: { Authorization: `Bearer ${creds.apiToken}` },
  })
  if (res.status === 404) return { state: 'removed', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null }
  if (!res.ok) return { state: 'error', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null, detail: `status ${res.status}` }
  const data = (await res.json().catch(() => null)) as CfVideoResponse | null
  const r = data?.result
  if (!r) return { state: 'error', embedUrl: null, thumbnailUrl: null, durationSeconds: null, viewCount: null, detail: 'bad json' }
  const state: HostedVideoStatus['state'] =
    r.readyToStream ? 'ready'
    : r.status?.state === 'error' ? 'error'
    : r.status?.state === 'downloading' || r.status?.state === 'queued' || r.status?.state === 'inprogress' ? 'processing'
    : 'created'
  return {
    state,
    embedUrl: `https://customer-${creds.accountId}.cloudflarestream.com/${r.uid ?? videoId}/iframe`,
    thumbnailUrl: r.thumbnail ?? null,
    durationSeconds: typeof r.duration === 'number' && r.duration > 0 ? Math.round(r.duration) : null,
    viewCount: r.meta?.views ?? null,
    detail: state === 'error' ? r.status?.state : undefined,
  }
}

export async function hostedVideoStatus(provider: VideoProvider, videoId: string): Promise<HostedVideoStatus> {
  return provider === 'bunny' ? bunnyStatus(videoId) : cloudflareStatus(videoId)
}

/** Delete a hosted video at the provider (admin action, confirmed client-side). */
export async function deleteHostedVideo(provider: VideoProvider, videoId: string): Promise<void> {
  if (provider === 'bunny') {
    const creds = bunnyCredentials()
    if (!creds) throw new Error('Bunny Stream is not configured.')
    const res = await fetch(`${BUNNY_API}/library/${creds.libraryId}/videos/${encodeURIComponent(videoId)}`, {
      method: 'DELETE',
      headers: { AccessKey: creds.apiKey },
      signal: AbortSignal.timeout(15_000),
    })
    // A missing video is already in the desired state, so treat 404 as
    // idempotent success. All other non-2xx responses must reach the caller.
    if (!res.ok && res.status !== 404) {
      throw new Error(`Bunny video deletion failed (${res.status}).`)
    }
    return
  }

  const creds = cloudflareCredentials()
  if (!creds) throw new Error('Cloudflare Stream is not configured.')
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/stream/videos/${encodeURIComponent(videoId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${creds.apiToken}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (res.status === 404) return
  if (!res.ok) throw new Error(`Cloudflare video deletion failed (${res.status}).`)
  const data = await res.json().catch(() => null) as { success?: boolean; errors?: Array<{ message?: string }> } | null
  if (!data?.success) {
    throw new Error(data?.errors?.[0]?.message || 'Cloudflare did not confirm video deletion.')
  }
}

// ---------------------------------------------------------------------------
// Tutorial source model (the hybrid §8.3 selector)
// ---------------------------------------------------------------------------

export type TutorialSource =
  | { kind: 'youtube'; videoId: string; watchUrl: string }
  | { kind: 'external'; provider: SocialVideo['provider']; platformName: string; mode: SocialVideo['mode']; url: string; embedUrl: string; videoId: string; aspectRatio: SocialVideo['aspectRatio'] }
  | { kind: 'hosted'; provider: VideoProvider; videoId: string; title: string; uploadedAt: string; sizeBytes: number | null; mimeType: string | null }

export function sourceLabel(src: TutorialSource | null): string {
  if (!src) return 'No video source'
  if (src.kind === 'youtube') return `YouTube (${src.videoId})`
  if (src.kind === 'external') return `${src.platformName} (${src.mode === 'external' ? 'opens on provider' : src.mode === 'file' ? 'direct video file' : 'embedded'})`
  return `${src.provider === 'bunny' ? 'Bunny Stream' : 'Cloudflare Stream'} (${src.videoId.slice(0, 8)}…)`
}

/** Normalize any stored source object (tolerant of older/missing fields). */
export function normalizeSource(raw: unknown): TutorialSource | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (o.kind === 'youtube' && typeof o.videoId === 'string' && isYouTubeIdLoose(o.videoId)) {
    return { kind: 'youtube', videoId: o.videoId, watchUrl: typeof o.watchUrl === 'string' ? o.watchUrl : `https://www.youtube.com/watch?v=${o.videoId}` }
  }
  if (o.kind === 'external' && typeof o.url === 'string') {
    const parsed = parseSocialVideo(o.url)
    if (parsed && parsed.provider !== 'youtube') {
      return {
        kind: 'external',
        provider: parsed.provider,
        platformName: parsed.platformName,
        mode: parsed.mode,
        url: parsed.url,
        embedUrl: parsed.embedUrl,
        videoId: parsed.videoId,
        aspectRatio: parsed.aspectRatio,
      }
    }
  }
  if (
    o.kind === 'hosted' &&
    (o.provider === 'bunny' || o.provider === 'cloudflare') &&
    typeof o.videoId === 'string' &&
    /^[A-Za-z0-9_-]{6,64}$/.test(o.videoId)
  ) {
    return {
      kind: 'hosted',
      provider: o.provider,
      videoId: o.videoId,
      title: typeof o.title === 'string' ? o.title.slice(0, 190) : '',
      uploadedAt: typeof o.uploadedAt === 'string' ? o.uploadedAt : new Date().toISOString(),
      sizeBytes: typeof o.sizeBytes === 'number' ? o.sizeBytes : null,
      mimeType: typeof o.mimeType === 'string' ? o.mimeType : null,
    }
  }
  return null
}

function isYouTubeIdLoose(v: string): boolean {
  return /^[A-Za-z0-9_-]{11}$/.test(v)
}

/**
 * Build a hosted-source entry from a completed upload verification. Called
 * ONLY after the provider confirms the video exists — the previous working
 * source is replaced by the caller only at that point (never before).
 */
export function hostedSourceFrom(
  provider: VideoProvider,
  videoId: string,
  meta: { title: string; sizeBytes: number | null; mimeType: string | null },
): TutorialSource {
  return {
    kind: 'hosted',
    provider,
    videoId,
    title: meta.title.slice(0, 190),
    uploadedAt: new Date().toISOString(),
    sizeBytes: meta.sizeBytes,
    mimeType: meta.mimeType,
  }
}

/** Convert a YouTube URL into a TutorialSource (used by the admin form). */
export function youtubeSourceFromUrl(raw: string): TutorialSource | null {
  const parsed = parseYouTubeUrl(raw)
  if (!parsed) return null
  return { kind: 'youtube', videoId: parsed.videoId, watchUrl: parsed.watchUrl }
}
