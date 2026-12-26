import { NextRequest, NextResponse } from 'next/server'
import { parseSocialVideo } from '@/lib/social-video'
import { clientKeyFrom, rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const META_GRAPH_VERSION = (process.env.META_GRAPH_API_VERSION || 'v27.0').trim()
const META_GRAPH_VERSION_RE = /^v\d+\.\d+$/

type OEmbedPayload = { html?: unknown; type?: unknown; provider_name?: unknown }

function extractAllowedIframe(html: string, provider: 'facebook' | 'tiktok'): string | null {
  // oEmbed returns markup from the provider. Only its iframe URL is consumed;
  // returned HTML/scripts are never injected into Muxamil.
  const match = /<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(html)
  const rawSrc = (match?.[1] || match?.[2] || '').replace(/&amp;/g, '&').replace(/&#x2F;/g, '/')
  if (!rawSrc) return null

  try {
    const src = new URL(rawSrc)
    if (src.protocol !== 'https:') return null

    if (provider === 'facebook') {
      const allowedHost = src.hostname === 'www.facebook.com' || src.hostname === 'web.facebook.com'
      const allowedPath = src.pathname === '/plugins/video.php' || src.pathname === '/plugins/post.php'
      return allowedHost && allowedPath ? src.toString() : null
    }

    const allowedHost = src.hostname === 'www.tiktok.com' || src.hostname === 'tiktok.com'
    return allowedHost && /^\/player\/v1\/[0-9]{10,25}$/.test(src.pathname) ? src.toString() : null
  } catch {
    return null
  }
}

function extractAllowedInstagramPermalink(html: string): string | null {
  // Consume only the permalink emitted in Meta's official oEmbed markup. Never inject provider HTML.
  const match = /\bdata-instgrm-permalink\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(html)
  const raw = (match?.[1] || match?.[2] || '').replace(/&amp;/g, '&').replace(/&#x2F;/g, '/')
  if (!raw) return null
  try {
    const permalink = new URL(raw)
    if (permalink.protocol !== 'https:' || !['www.instagram.com', 'instagram.com'].includes(permalink.hostname)) return null
    const route = /^\/(p|reel|tv)\/([A-Za-z0-9_-]{5,30})\/?$/.exec(permalink.pathname)
    if (!route) return null
    return `https://www.instagram.com/${route[1]}/${route[2]}/`
  } catch {
    return null
  }
}
async function fetchOEmbed(endpoint: string, originalUrl: string, maxWidth: number) {
  const graphVersion = META_GRAPH_VERSION_RE.test(META_GRAPH_VERSION) ? META_GRAPH_VERSION : 'v27.0'
  const apiUrl = new URL(`https://graph.facebook.com/${graphVersion}/${endpoint}`)
  apiUrl.searchParams.set('url', originalUrl)
  apiUrl.searchParams.set('maxwidth', String(maxWidth))
  apiUrl.searchParams.set('omitscript', 'true')
  if (endpoint === 'instagram_oembed') {
    apiUrl.searchParams.set('hidecaption', 'true')
  } else {
    apiUrl.searchParams.set('useiframe', 'true')
  }

  const response = await fetch(apiUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'force-cache',
    next: { revalidate: 600 },
    signal: AbortSignal.timeout(8_000),
  })
  if (!response.ok) return null
  const body = await response.json() as OEmbedPayload
  if (typeof body.html !== 'string') return null
  return body.html
}

/**
 * Resolve official provider oEmbed responses to a tightly allow-listed iframe.
 * This is intentionally limited to public Facebook and TikTok content; private,
 * deleted, age/region restricted, or embedding-disabled videos remain blocked
 * by the provider and are not proxied or scraped by Muxamil.
 */
export async function GET(req: NextRequest) {
  if (!rateLimit('video-embed-resolve', clientKeyFrom(req), 20, 60_000)) {
    return NextResponse.json({ ok: false, error: 'Too many video embed requests.' }, { status: 429 })
  }

  const rawUrl = (req.nextUrl.searchParams.get('url') || '').trim()
  if (!rawUrl || rawUrl.length > 2000) {
    return NextResponse.json({ ok: false, error: 'A valid video URL is required.' }, { status: 400 })
  }

  const video = parseSocialVideo(rawUrl)
  if (!video || !['facebook', 'instagram', 'tiktok'].includes(video.provider)) {
    return NextResponse.json({ ok: false, error: 'This provider does not use this resolver.' }, { status: 422 })
  }

  try {
    if (video.provider === 'facebook') {
      // Meta made its oEmbed endpoints tokenless for public content on
      // 2026-06-15. Try the video endpoint first, then public post oEmbed for
      // story/permalink/share URLs that contain a video attachment.
      const videoHtml = await fetchOEmbed('oembed_video', video.url, 1280).catch(() => null)
      const videoEmbed = videoHtml ? extractAllowedIframe(videoHtml, 'facebook') : null
      if (videoEmbed) {
        return NextResponse.json(
          { ok: true, provider: 'facebook', embedUrl: videoEmbed },
          { headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' } },
        )
      }

      const postHtml = await fetchOEmbed('oembed_post', video.url, 1280).catch(() => null)
      const postEmbed = postHtml ? extractAllowedIframe(postHtml, 'facebook') : null
      if (postEmbed) {
        return NextResponse.json(
          { ok: true, provider: 'facebook', embedUrl: postEmbed },
          { headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' } },
        )
      }
    } else if (video.provider === 'instagram') {
      // Meta Instagram oEmbed validates public posts/reels and returns its canonical permalink.
      // The browser renders this permalink with Instagram's official embed.js; raw provider HTML is never injected.
      const instagramHtml = await fetchOEmbed('instagram_oembed', video.url, 658).catch(() => null)
      const instagramEmbed = instagramHtml ? extractAllowedInstagramPermalink(instagramHtml) : null
      if (instagramEmbed) {
        return NextResponse.json(
          { ok: true, provider: 'instagram', embedUrl: instagramEmbed },
          { headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' } },
        )
      }
    } else {
      // TikTok's official oEmbed API expands vm.tiktok.com/vt.tiktok.com short
      // links and returns the current player/v1 iframe URL.
      const apiUrl = new URL('https://www.tiktok.com/oembed')
      apiUrl.searchParams.set('url', video.url)
      const response = await fetch(apiUrl, {
        headers: { Accept: 'application/json' },
        cache: 'force-cache',
        next: { revalidate: 600 },
        signal: AbortSignal.timeout(8_000),
      })
      if (response.ok) {
        const body = await response.json() as OEmbedPayload
        if (typeof body.html === 'string') {
          const embedUrl = extractAllowedIframe(body.html, 'tiktok')
          if (embedUrl) {
            return NextResponse.json(
              { ok: true, provider: 'tiktok', embedUrl },
              { headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' } },
            )
          }
        }
      }
    }
  } catch (error) {
    console.warn('[video-embed] provider resolution failed:', error instanceof Error ? error.message : 'unknown error')
  }

  return NextResponse.json(
    { ok: false, error: 'The provider did not return an embeddable public player for this video.' },
    { status: 422, headers: { 'Cache-Control': 'no-store' } },
  )
}
