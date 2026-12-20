/* Muxamil.co — PWA service worker (Web Push + safe offline support)
 *
 * Responsibilities:
 *   1. `push`        → display the notification (tag dedupes duplicates)
 *   2. `notificationclick` → focus an open tab or open the deep link
 *   3. `fetch`       → SAFE offline support:
 *        - static assets (same-origin _next/static, icons, branding): cache-
 *          first with versioned caches and activation-time cleanup
 *        - navigations (documents): network-first; on failure serve the
 *          offline fallback page (never a cached authenticated document)
 *        - everything else (ALL /api/*, Supabase, sockets, auth): network
 *          only — NEVER cached (spec §6.7: no tokens, no private messages,
 *          no admin content, no authenticated API responses in the cache)
 *   4. updates: skipWaiting + clients.claim so new deployments activate
 *      immediately — no stale-deployment lockouts.
 *
 * Payload shape sent by src/lib/push.ts: {title, body, url, tag}
 */

const VERSION = 'v3'
const STATIC_CACHE = `muxamil-static-${VERSION}`
const NAV_CACHE = `muxamil-nav-${VERSION}`
const OFFLINE_URL = '/offline.html'
const MAX_STATIC_ENTRIES = 120

/* Same-origin static assets that are safe to cache: immutable build chunks
 * (_next/static is content-hashed), icons, the manifest, the offline page
 * and branding files. NEVER /api/*, never cross-origin. */
function isStaticAsset(url) {
  if (url.origin !== self.location.origin) return false
  if (url.pathname.startsWith('/api/')) return false
  return (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/branding/') ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/site.webmanifest' ||
    url.pathname === '/offline.html' ||
    /^\/(icon-192|icon-512|apple-touch-icon|favicon-32)\.png$/.test(url.pathname) ||
    url.pathname === '/favicon.ico' ||
    url.pathname === '/logo.svg'
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // Pre-cache the offline fallback so it exists before it's needed.
      const cache = await caches.open(NAV_CACHE)
      await cache.add(OFFLINE_URL).catch(() => {})
      await self.skipWaiting()
    })()
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Delete every stale cache version.
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((k) => !k.startsWith(`muxamil-`) || (k !== STATIC_CACHE && k !== NAV_CACHE)).map((k) => caches.delete(k))
      )
      await self.clients.claim()
    })()
  )
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    // Some providers send plain text — still show something useful.
    data = { title: 'Muxamil.co', body: event.data ? event.data.text() : 'You have a new notification.' }
  }
  const title = data.title || 'Muxamil.co'
  const options = {
    body: data.body || 'You have a new notification.',
    tag: data.tag || undefined, // collapse duplicates per notification id
    icon: '/icon-192.png',
    badge: '/branding/muxamil-logo-icon.png',
    data: { url: data.url || '/' },
    // Let the operating system use the site's normal notification sound.
    // Android/browser notification settings still control sound and DND.
    silent: false,
    renotify: true,
    requireInteraction: true,
    // Vibrate pattern for supported mobile browsers/devices.
    vibrate: [180, 90, 180, 90, 260],
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const requested = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    (async () => {
      let target
      try {
        target = new URL(requested, self.location.origin)
      } catch {
        target = new URL('/', self.location.origin)
      }
      // Push payloads are server-generated, but enforce same-origin again at
      // the browser boundary so a malformed/stale item can never redirect out.
      if (target.origin !== self.location.origin) target = new URL('/', self.location.origin)

      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // Prefer an existing same-origin tab, focus it, then navigate to the
      // exact queue/conversation. Relative hash-only links are rooted correctly.
      for (const client of clientList) {
        try {
          if (new URL(client.url).origin !== self.location.origin) continue
        } catch {
          continue
        }
        await client.focus()
        if ('navigate' in client) {
          try {
            await client.navigate(target.href)
          } catch {
            /* The tab is focused; the notification remains usable. */
          }
        }
        return
      }
      await self.clients.openWindow(target.href)
    })()
  )
})

/* Safe fetch handling. CRITICAL rules (spec §6.7):
 *   - /api/* and cross-origin (Supabase, sockets) are NEVER intercepted
 *     beyond a pass-through — nothing private can enter any cache.
 *   - Navigations: network-first (fresh HTML on every visit → deployments
 *     apply immediately); offline → the static fallback page. Cached HTML
 *     documents are intentionally NOT served — a cached authenticated
 *     document could leak or go stale. */
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  let url
  try {
    url = new URL(req.url)
  } catch {
    return
  }

  // Pass-through: API calls, Supabase, anything cross-origin, service
  // worker scope of other origins. No cache.put can ever run for these.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return
  }

  // Static assets → cache-first (they are content-hashed / immutable).
  if (isStaticAsset(url)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req, { ignoreSearch: true })
        if (cached) return cached
        try {
          const res = await fetch(req)
          if (res && res.ok) {
            const cache = await caches.open(STATIC_CACHE)
            await cache.put(req, res.clone())
            // Bound the cache so it cannot grow forever.
            const keys = await cache.keys()
            if (keys.length > MAX_STATIC_ENTRIES) {
              await Promise.all(keys.slice(0, keys.length - MAX_STATIC_ENTRIES).map((k) => cache.delete(k)))
            }
          }
          return res
        } catch {
          return new Response('', { status: 504, statusText: 'Offline' })
        }
      })()
    )
    return
  }

  // Document navigations → network-first with the offline fallback.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(req)
        } catch {
          const fallback = await caches.match(OFFLINE_URL, { ignoreSearch: true })
          if (fallback) return fallback
          return new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline — Muxamil.co</title><body style="font-family:system-ui;background:#020817;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center"><div style="text-align:center"><h1>You are offline</h1><p style="opacity:.7">Muxamil.co needs a connection. Reconnect and try again.</p></div></body>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )
        }
      })()
    )
  }
})
