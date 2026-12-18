# Advanced Platform Features — Implementation Guide

This document describes the five major feature groups added to Muxamil.co
on 2026-12-10 and how to operate them. **No SQL editor action or manual
Supabase configuration is required** — every feature runs on the platform's
existing `settings_versions` KV convention (see "Data storage" below).

Feature groups:

1. WhatsApp-style Status system (Part 4)
2. Website Features & Video Learning Hub (Part 5)
3. PWA / Install Muxamil App (Part 6)
4. Date-wise Posts Archive (Part 7)
5. Social video embedding in the admin post editor (Part 8)

---

## Data storage (no DDL required)

The live Supabase project cannot accept DDL from the app (no DB password —
the same constraint documented in
`docs/sql-reference/2026-08-30-pending-features-reference.sql`). Following the
established convention (`src/lib/compat-store.ts`), all new structures are
namespaced KV rows in the existing `settings_versions` table:

| Namespace | Contents |
|---|---|
| `mux:status:<uuid>` | One status item (image/video/youtube/text/link) |
| `mux:status_view:<statusId>:<viewerKey>` | Unique viewer marks |
| `mux:status_perm:<userId>` | Per-user publishing permission grant |
| `mux:status_settings` | Publishing master switch |
| `mux:wf_cat:<slug>` | Learning Hub category |
| `mux:wf_video:<slug>` | Learning Hub video (drafts stay private) |
| `mux:wf_view:<slug>:<viewerKey>` | Video page-view counters |
| `mux:wf_settings` | Featured-video setting |
| `mux:post_video:<postId>` | Social video embed of a post |

A reference SQL migration with equivalent native tables ships at
`docs/sql-reference/2026-12-10-status-learninghub-pwa-reference.sql` for the day DB
access exists. It is optional: the KV rows are the source of truth either way.

Anonymous viewer identification is deliberately approximate: a random
per-browser id (localStorage `mux-visitor-id`), SHA-256 hashed before use,
sent via the `X-Mux-Visitor` header. It counts the same browser as the same
viewer but can never identify a person. The admin viewer list labels those
rows "Anonymous visitor".

---

## 1. Status system

**Who can publish:** admins always. For members the admin picks a global
publishing mode (Admin Panel → Statuses → Permissions, §9A):

- **Allow all users to publish statuses** — every eligible member can
  publish; new members receive access automatically, no individual grants
  needed. Blocked members are excluded (server-side check per publish).
- **Selected members only** — the original system: only explicitly granted
  members (search → Grant; grants are stored permanently and reactivate
  whenever this mode is on).
- **Disabled — admins only.**

All authorization is enforced server-side in `/api/statuses/publish` via
`canPublishStatus` — a member without permission gets 403 even on direct
API calls. Switching modes never erases individual grants; the KV rows
(`mux:status_perm:<uuid>`) persist untouched.

**Publishing sources** (StatusPublisher dialog, Dashboard status row → "+"):
- Device gallery: photo (≤10–15 MB) or video (≤100 MB) via `/api/upload`
  (magic-byte sniffed, per-user storage paths, existing buckets)
- Existing platform media URL (paste a storage URL)
- YouTube link (watch / youtu.be / embed / shorts; validated, embedded via
  official youtube-nocookie player)
- Text status (700 chars, 6 backgrounds, 3 alignments)
- External link (validated http(s), optional title/description)

Every status has a caption, visibility (Public / Members only) and expiry
(default exactly 24h from publish; optional 48h / 3d / 7d). Expiry is
computed server-side at publish; reads re-check `expiresAt` so expired
statuses disappear from rows, viewers, avatar rings and public APIs.

**Dashboard:** the Status Updates row sits at the top of Home. Unseen
statuses show an animated emerald ring (single source:
`ProfileAvatarWithStatus`); viewed statuses show a muted ring; expired
statuses show none.

**Viewer:** full-screen with per-item progress bars, auto-advance
(images 5s, text 6s), uploaded videos advance on their own duration,
YouTube items wait for the user (player controls are never fought), pause /
resume, mute, prev / next, keyboard navigation, viewer list for owners.

**Admin management** (Admin Panel → Statuses):
- Active tab: extend expiry (1–168h), hide (moderation), delete, view counts
- Expired & hidden tab: restore or delete
- Permissions tab: three clearly-labelled groups — 1 · Global publishing
  access (the mode selector above), 2 · Individual member permissions
  (search & grant), 3 · Permitted publishers (revoke). Switching the global
  mode never erases individual grants.
- Publish dialog with all five sources

Realtime events (`status:new`, `status:updated`, `status:removed`) refresh
open dashboards instantly when the realtime sidecar is running.

## 2. Website Features & Video Learning Hub

**Dashboard:** exactly ONE entry card ("Website Features / Explore
Muxamil.co / Watch Videos") — no video listings on the homepage, per the
strict design requirement.

**Library** (sidebar → Website Features): search, featured video, category
chips with counts, 16:9 video grid, Recently added section. All content is
dynamic from the KV store — nothing is hardcoded.

**Watch view:** breadcrumb, responsive 16:9 official YouTube player
(click-to-load on cards, auto-load after a deliberate navigation), title,
category, duration, views, creator credit, full description, chapters with
timestamps, step-by-step instructions, important notes, helpful links,
related guides and prev/next navigation.

**Hosting model:** tutorial videos live on YouTube only. The platform never
uploads or stores video files; only metadata + custom thumbnails/creator
logos (platform storage) are persisted. Unavailable videos show the
required fallback: "This video is currently unavailable. Please check back
later."

**Admin management** (Admin Panel → Website Features):
- Videos tab: add/edit dialog with live YouTube URL validation + thumbnail
  preview, custom thumbnail (upload or paste URL), creator name/logo,
  duration, category, featured badge, display order, chapters, steps,
  notes, links; Save draft / Publish; quick publish-unpublish and
  library-feature toggles; search + status filter; view analytics per video
- Categories tab: create/edit/delete with icon, description, order,
  publish state. Deleting a category keeps its videos running (safe delete).
  Eleven sensible default categories are seeded automatically on first
  admin visit and remain fully editable.

## 3. PWA / Install Muxamil App

- `public/site.webmanifest` — official branding, maskable icon, app
  shortcuts (Home, Work Hub), standalone display, theme colors
- Dashboard compact card + Settings → App section
- Native install prompt on eligible browsers (Chrome/Edge/Android/Safari 17+);
  the UI only claims success after the browser confirms
- iOS Safari: step-by-step Share → Add to Home Screen instructions (no fake
  install button)
- Already-installed detection (standalone display-mode + appinstalled event)
  stops repeat prompts
- Service worker (`public/sw.js` v3): cache-first ONLY for content-hashed
  static assets (`_next/static`, icons, branding, offline page), bounded at
  120 entries with versioned cache names purged on activation; network-first
  for documents with an offline fallback page (`/offline.html`);
  `/api/*` and all cross-origin traffic (Supabase, sockets) are NEVER
  intercepted or cached — auth tokens, private messages and admin content
  can never enter the cache. `skipWaiting` + `clients.claim` keep
  deployments fresh.

## 4. Date-wise Posts Archive

The posts feed filter bar gains: All Posts / Today's Posts / Yesterday's
Posts / Select Date (calendar picker, bounded 1990→today) / Clear filter.

Dates are Pakistan-local (Asia/Karachi, fixed UTC+05:00). The server
converts the picked PKT date into UTC boundaries and filters in the
database (`created_at >= start AND < end`) — server-side, with the existing
keyset pagination, likes/views/pinned behavior untouched. Member comment endpoints remain retired in the current source; admin moderation still covers historical comment rows. The
browser's timezone is never used.

## 5. Social video embedding in posts

The admin post composer gains "Add Video Link" (optional) after the link
field: paste a YouTube / Facebook / Instagram / Vimeo URL, see a live
validated preview with the provider badge, optionally set a custom
thumbnail/banner. Members see a lazy click-to-play 16:9 embed inside the
post (official provider player), with a graceful "currently unavailable"
fallback + external link for restricted videos.

Security: URLs are validated against a strict provider allowlist
(`src/lib/social-video.ts`); embed URLs are ALWAYS generated server-side;
no arbitrary iframe HTML is ever accepted; CSP `frame-src`/`img-src` were
extended for exactly the official provider embed hosts (both in
`next.config.ts` and `src/proxy.ts`).

The field is also editable via the post edit dialog flow (PATCH
`/api/posts/[id]` accepts `videoLink`).

---

## Testing

Run the unit tests for the new logic:

```bash
npx tsx scripts/test-new-features.ts
```

Covers: YouTube URL parsing (all four formats + rejects), social video
allowlist (accepts/rejects), PKT date boundary math (today/yesterday/picked
dates, UTC conversion), status item validation (kinds, expiry bounds,
media origin checks), and status viewer key format.
