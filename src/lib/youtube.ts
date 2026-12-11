/**
 * YouTube URL parsing + safe embed configuration (shared by the Status
 * system, the Website Features Learning Hub and social video post links).
 *
 * Security model: ONLY URLs pointing at youtube.com / youtu.be hosts are
 * accepted. Arbitrary iframe HTML is never accepted anywhere — every
 * consumer renders through the official YouTube IFrame embed at
 * https://www.youtube-nocookie.com (privacy-enhanced), which is the single
 * frame-src allowed by next.config.ts CSP.
 */

export type ParsedYouTube = {
  videoId: string
  /** Canonical watch URL for external links / thumbnails. */
  watchUrl: string
  /** Privacy-enhanced embed origin (CSP frame-src allow-listed). */
  embedBase: string
  thumbnailUrl: string
  /** Standard embed URL with modest hardening params. */
  embedUrl: string
  /** yt-<id> DOM id usable by the IFrame Player API. */
  iframeId: string
}

const YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
])

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/

/** Reject URLs that are not absolute http(s) YouTube links. */
function parseRawUrl(raw: string): URL | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500) return null
  if (!/^https?:\/\//i.test(trimmed)) return null
  try {
    return new URL(trimmed)
  } catch {
    return null
  }
}

/**
 * Extract an 11-char YouTube video id from a URL, or null when the URL is
 * not a supported YouTube link. Handles watch?v=, youtu.be/<id>, /embed/<id>,
 * /shorts/<id>, and music.youtube.com watch links. Extra params (t=, list=,
 * si=, utm_*) are tolerated and ignored — never forwarded to the embed.
 */
export function extractYouTubeId(raw: string): string | null {
  const u = parseRawUrl(raw)
  if (!u) return null
  if (!YT_HOSTS.has(u.hostname.toLowerCase())) return null
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null

  const seg = u.pathname.split('/').filter(Boolean)
  const idFromQuery = u.searchParams.get('v')
  let id: string | null = null

  if (u.hostname.toLowerCase() === 'youtu.be' || u.hostname.toLowerCase() === 'www.youtu.be') {
    id = seg[0] ?? null
  } else if (seg[0] === 'watch') {
    id = idFromQuery
  } else if (seg[0] === 'embed' || seg[0] === 'shorts' || seg[0] === 'v') {
    id = seg[1] ?? null
  } else if (idFromQuery) {
    // Bare youtube.com/?v=<id>
    id = idFromQuery
  }

  return id && YT_ID_RE.test(id) ? id : null
}

/** Full parse for rendering. Returns null for invalid/unsupported URLs. */
export function parseYouTubeUrl(raw: string): ParsedYouTube | null {
  const videoId = extractYouTubeId(raw)
  if (!videoId) return null
  return {
    videoId,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedBase: 'https://www.youtube-nocookie.com',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1`,
    iframeId: `yt-${videoId}`,
  }
}

/** True when the string is a bare, well-formed YouTube video id. */
export function isYouTubeId(raw: string): boolean {
  return YT_ID_RE.test(raw.trim())
}

/**
 * Safe external link normalization for status "external link" entries and
 * tutorial helpful links: must be absolute http(s), no javascript:/data:,
 * and never relative or protocol-relative (those could bypass validation).
 */
export function sanitizeExternalLink(raw: string): string | null {
  const u = parseRawUrl(raw)
  if (!u) return null
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  // Host must be a valid hostname with a dot (or localhost for dev links).
  if (!u.hostname || !u.hostname.includes('.')) return null
  return u.toString().slice(0, 2000)
}
