import { parseYouTubeUrl } from './youtube'

/**
 * Social video link parsing for official posts (spec Part 8).
 *
 * Security model — a strict provider allowlist, internal embed-URL
 * generation and zero raw HTML acceptance:
 *   • YouTube  → official youtube-nocookie embed (CSP frame-src allow-listed)
 *   • Facebook → official Facebook Plugin embed URL (facebook.com/plugins/video.php)
 *   • Instagram → official Instagram embed /embed URL
 * Vimeo links are also accepted (player.vimeo.com is already in the CSP for
 * project videos). Any other host is rejected at validation time — the
 * stored value is only ever a canonical provider URL + derived embed URL.
 */

export type SocialVideoProvider = 'youtube' | 'facebook' | 'instagram' | 'vimeo'

export type SocialVideo = {
  provider: SocialVideoProvider
  /** Canonical public URL of the video (for external links). */
  url: string
  /** Generated embed URL (never client-supplied). */
  embedUrl: string
  /** Provider icon key for the UI. */
  videoId: string
}

function toUrl(raw: string): URL | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500) return null
  if (!/^https?:\/\//i.test(trimmed)) return null
  try {
    return new URL(trimmed)
  } catch {
    return null
  }
}

const ALLOWED_FB_PATH = /^\/(?:(?:watch\/?|plugins\/video\.php|[^/]+\/videos\/|reel\/|video\.php)).*/i

/**
 * Parse + validate a social video URL. Returns null for anything that is not
 * a supported provider link. The returned embedUrl is ALWAYS generated here
 * from the parsed id — clients never supply embed URLs.
 */
export function parseSocialVideo(raw: string): SocialVideo | null {
  const u = toUrl(raw)
  if (!u) return null
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '')

  // YouTube
  const yt = parseYouTubeUrl(raw)
  if (yt) {
    return { provider: 'youtube', url: yt.watchUrl, embedUrl: yt.embedUrl, videoId: yt.videoId }
  }

  // Vimeo — vimeo.com/<id> or player.vimeo.com/video/<id>
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const seg = u.pathname.split('/').filter(Boolean)
    const id = host === 'vimeo.com' ? seg[0] : seg[0] === 'video' ? seg[1] : null
    if (id && /^\d{4,12}$/.test(id)) {
      return {
        provider: 'vimeo',
        url: `https://vimeo.com/${id}`,
        embedUrl: `https://player.vimeo.com/video/${id}?dnt=1`,
        videoId: id,
      }
    }
    return null
  }

  // Facebook — watch/?v=<id>, /video.php?v=<id>, <page>/videos/<id>, /reel/<id>
  if (host === 'facebook.com' || host === 'fb.watch') {
    let id: string | null = null
    const seg = u.pathname.split('/').filter(Boolean)
    const vParam = u.searchParams.get('v')
    if (vParam && /^\d{6,20}$/.test(vParam)) {
      id = vParam
    } else if (seg[0] === 'watch' || seg[0] === 'video.php') {
      id = vParam
    } else if (seg[0] === 'reel' && seg[1]) {
      id = seg[1]
    } else if (seg.length >= 2 && seg[1] === 'videos' && seg[2]) {
      id = seg[2]
    }
    if (id && /^\d{6,20}$/.test(id)) {
      return {
        provider: 'facebook',
        url: `https://www.facebook.com/watch/?v=${id}`,
        embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
          `https://www.facebook.com/watch/?v=${id}`
        )}&show_text=false`,
        videoId: id,
      }
    }
    return null
  }

  // Instagram — /p/<code>, /reel/<code>, /tv/<code>
  if (host === 'instagram.com' || host === 'instagr.am') {
    const seg = u.pathname.split('/').filter(Boolean)
    const kind = seg[0] === 'p' || seg[0] === 'reel' || seg[0] === 'tv' ? seg[0] : null
    const code = kind ? seg[1] : null
    if (kind && code && /^[A-Za-z0-9_-]{5,20}$/.test(code)) {
      return {
        provider: 'instagram',
        url: `https://www.instagram.com/${kind}/${code}/`,
        embedUrl: `https://www.instagram.com/${kind}/${code}/embed`,
        videoId: code,
      }
    }
    return null
  }

  return null
}

/** Client-safe provider labels. */
export const SOCIAL_VIDEO_LABELS: Record<SocialVideoProvider, string> = {
  youtube: 'YouTube',
  facebook: 'Facebook',
  instagram: 'Instagram',
  vimeo: 'Vimeo',
}

/** Provider brand tint for the fallback card UI. */
export const SOCIAL_VIDEO_TINT: Record<SocialVideoProvider, string> = {
  youtube: 'text-red-600 dark:text-red-400',
  facebook: 'text-blue-600 dark:text-blue-400',
  instagram: 'text-pink-600 dark:text-pink-400',
  vimeo: 'text-sky-600 dark:text-sky-400',
}
