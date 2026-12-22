# Changelog — Muxamil.co (CommHub)

All notable changes to the platform. Dates are UTC.

## [Unreleased] — 2026-12-20 — Member/admin push delivery repair

- Push subscriptions are now account-scoped: a shared browser endpoint can be registered for both an administrator and a member without one account overwriting the other.
- Legacy endpoint rows are migrated only to the account that already owns them; unsubscribe removes only that account's association and retains the browser endpoint while another account still uses it.
- Work Hub notification delivery repairs legacy member/admin identity links against the normalized Muxamil account email when a linked Supabase id is missing.
- Added authenticated `POST /api/push/test` and a **Send test alert** control so member and admin accounts can independently verify provider acceptance.
- Added explicit per-account opt-out state so refresh/onboarding cannot silently re-register a device after that account turns alerts off.
- Provider acceptance is reported separately from confirmed device display.
- No new database schema migration is required.
- Validation: 11 edited TypeScript/TSX files passed TypeScript syntax transpilation; service-worker JS passed `node --check`. Full typecheck/build and physical-device delivery remain unverified because dependency installation timed out in this environment.

## [Unreleased] — 2026-12-20 — Notification coverage and one-tap device onboarding

- Added an authenticated one-tap important-alert onboarding banner to the main
  Muxamil app and Work Hub. The native browser permission request is made only
  from the user's explicit button click; already-granted subscriptions are
  silently re-synced to the signed-in account. Dismissal is scoped per account.
- Expanded Work Hub Web Push to cover initial card/Gmail submission receipt,
  payout details saved, administrator-ready submissions, review outcomes,
  support replies, account decisions and payment events. A new submission and
  the later transition to ready-for-review are distinct events.
- Ensured direct messages and administrator replies remain important alerts
  even when optional social notification preferences are disabled. Added push
  coverage for account/security decisions and direct AI replies.
- Improved notification presentation for Work Hub receipt, Gmail-review,
  amount-adjustment, account and payment event types.
- Kept routine posts, videos, statuses, likes and follows out of device push.
  Full source-level coverage and deployment requirements are documented in
  `docs/NOTIFICATION-COVERAGE-AUDIT.md`.
- Validation: edited TypeScript/TSX files pass syntax transpilation and the
  service-worker script passes Node syntax validation. A complete production
  build and physical-device delivery test remain unverified in this environment.

## [Unreleased] — 2026-12-17 — Mobile video player sizing repair

- Fixed the Learning Hub / Watch Guide YouTube IFrame API player sizing. The
  generated iframe now receives the measured responsive viewport dimensions
  in pixels through the official `setSize()` API instead of relying on
  percentage iframe heights that can resolve incorrectly in mobile layouts.
- Anchored YouTube and social-video iframes to positioned 16:9 wrappers so the
  actual player fills the full video surface in feed posts, tutorial pages,
  status previews, project videos and hosted-player views.
- Kept YouTube's documented minimum 200 × 200 px player viewport, existing
  player controls, progress tracking, playback speed, resume behavior,
  fullscreen support and provider URLs.
- Improved native video sizing in post attachments, status previews and
  direct-message attachments to prevent narrow-screen overflow.
- See `docs/MOBILE-VIDEO-RESPONSIVE-FIX-2026-12-17.md` for changed files and
  verification limits. Production deployment and physical-device playback
  testing remain separate steps; this source package has not been deployed.

## [1.3.0] — 2026-12-13 — “Learning Hub, Video Ecosystem & Premium PWA”

The Website Features section transformed into a complete learning ecosystem,
plus genuine PWA installation. Additive only — every existing feature, record
and YouTube URL preserved; User Panel functionality untouched.
Full details: `DELIVERY-REPORT-LEARNING-HUB.md`.

### Premium Dashboard
- New **MUXAMIL LEARNING HUB** card: deep charcoal, purple aurora lighting,
  animated border glow, pulsing play badge, staggered heading entrance, spec
  text and “Watch Tutorials →” CTA. All CSS-only, `prefers-reduced-motion`
  honored. Placement per spec §4.4: header → status/feed controls → Learning
  Hub → Install card → date filters → posts.
- **Install Muxamil.co card** rebuilt on ONE centralized install controller
  (`src/lib/pwa-install.ts`): six accurate states (available / prompting /
  accepted / dismissed / installed / unavailable), the real native
  `beforeinstallprompt` prompt, honest iOS Share → Add to Home Screen
  guidance, in-app-browser (WhatsApp/Facebook) detection with open-in-browser
  guidance, purple-gradient CTA, and lightweight install analytics.

### Tutorial library — compact rows
- Library redesigned: single-column horizontal rows (icon | title /
  description / category · duration · Video guide | play + chevron) — no more
  16:9 thumbnail grids or duplicated Featured/Recently-Added sections.
- **Automatic Feature Icon engine**: deterministic keyword matching over
  title + category + feature name + tags (41 unit tests). Priority: admin
  image > admin icon > smart icon > clean default.
- Search (titles, descriptions, categories, feature names, tags), category
  chips with counts, Saved filter, Clear all filters.
- **My Learning Progress** (real data: completed / in progress / not started /
  overall %) and **Continue learning** rails with resume positions.

### Tutorial viewing — premium player
- New **HybridPlayer**: YouTube via the official IFrame Player API; hosted
  videos (Bunny/Cloudflare Stream) via the provider’s official iframe.
  Click-to-load facade (nothing loads until the user presses play).
- Typed playback-error taxonomy incl. **error 153** (missing Referer header —
  fixed app-wide via Referrer-Policy), with bounded retry + backoff for
  transient errors, Retry/Reload controls, and honest permanent-failure
  messages.
- **Continue Watching**: cross-device playback progress (periodic + pause +
  visibility-change + navigation saves, server-throttled against meaningless
  writes), resume badge on the facade, Start Again.
- Playback speed 0.5x–2x (persisted), click-to-seek chapters (collapsible),
  Save for Later bookmarks, optional feedback (yes / partial / still need
  help), related tutorials (admin-curated first, then same category),
  prev/next.

### Hybrid video hosting
- Provider adapter layer (Bunny Stream selected; Cloudflare Stream alternate)
  with honest configuration gating: `GET /api/admin/hosted-video` reports the
  real state; no env vars → the admin form shows “not configured” and nothing
  is faked. Signed one-time upload tickets; the previous source is kept until
  the provider verifies the new video. YouTube remains the default source.

### Admin intelligence
- Tutorial form covers every spec §24 group: source management (YouTube /
  direct upload with progress + cancel / existing hosted), artwork (custom
  image / 40-icon library / automatic), chapters, subtitles (SRT auto-converted
  to VTT server-side), related tutorials, tags, feature name, scheduled
  publishing.
- New **Analytics** tab (real recorded events: views, unique viewers, avg
  watch, completion rate, most/least watched, popular categories, custom date
  range), **Video health** tab (recheck via provider/oEmbed — a failed probe
  never marks a video broken), **Feedback** tab (responses, needs-improvement,
  user questions).
- **Scheduled publishing**: draft + future time; flipped server-side only
  (Vercel cron every 5 min with `CRON_SECRET`, guarded re-read at flip time);
  “New tutorial published” notifications fan out through the EXISTING
  notification system with `/?tutorial=<slug>` deep links.

### PWA fixes
- `site.webmanifest` + `manifest.json` aligned (theme `#7c3aed`, official
  branding icons, maskable); viewport theme-color updated.
- **Root cause found and fixed**: `useServiceWorker` existed but was never
  mounted by any component — the PWA could never register its service worker,
  so it was never installable. Now wired into both entry paths
  (commhub-app + work-guideline page). Browser-verified: SW registers and
  activates at scope `/`.
- CSP `frame-src` extended for the Bunny/Cloudflare players (both files kept
  in sync); the one YouTube embed missing `referrerPolicy` (project-view)
  fixed.

### Data & security
- All new structures follow the existing KV convention (`mux:wf_progress`,
  `wf_bookmark`, `wf_feedback`, `wf_event`, `wf_health`, `pwa_event`) — zero
  DDL; a reference-only SQL migration ships for the day DB access exists.
  New upload categories (`wf-media`, `wf-subtitle`) are admin-only,
  server-enforced; SRT converted to VTT before storage.
- New env names documented in `.env.example` (values never shipped):
  `VIDEO_PROVIDER`, `BUNNY_API_KEY`+`BUNNY_LIBRARY_ID` or
  `CLOUDFLARE_API_TOKEN`+`CLOUDFLARE_ACCOUNT_ID`, `CRON_SECRET`.

## [1.2.0] — 2026-12-11 — “Admin Panel Optimization & Global Control”

The existing Admin Panel reorganized and expanded — additive only, zero
feature regressions, User Panel untouched. No database migration required.
Full details: `DELIVERY-REPORT-ADMIN-OPTIMIZATION.md`.

### Admin Dashboard — priority redesign
- New **Work Guideline — Submission Center** widget: 8 live counts (new,
  pending reviews, under review, approved, rejected, payment pending, paid,
  overdue) with deep links and a prominent “Review All Submissions →”.
- New **Payment Queue** panel: approved-awaiting-payout rows with
  server-stored deadlines, overdue/due-soon badges, approved dates and
  review deep links (24-hour tracking; deadlines are never recomputed
  client-side).
- New stat cards: New members (7-day window), Open reports (live pulse),
  WG pending; all cards deep-link into their management pages with filters.
- Quick actions rebuilt: Create Post, Add Product, Review Work Submissions,
  Payment Queue, **Add Website Tutorial** (opens the existing editor in
  create mode), Manage Tutorials, Manage Users, Manage Status Permissions,
  View New Orders, Payments — all on the first screen.

### Global Status Publishing Permission
- Three admin-selectable modes, enforced server-side in
  `canPublishStatus`: **Allow all users** (every eligible member; blocked
  members excluded), **Selected members only** (the original grant system),
  **Disabled** (admins only).
- Permissions tab reorganized into three labelled groups (Global access /
  Individual grants / Permitted publishers). Switching modes never erases
  individual grants — they persist and reactivate.
- Backward compatible: stored rows without a mode keep the exact previous
  behavior (derived from the legacy `publishingEnabled` boolean).

### Navigation & search
- Sidebar reorganized into 9 spec-aligned groups; every previous item kept
  exactly once; param-aware active states (store sections, statuses tabs,
  website-features create mode all highlight their own entry).
- Admin search palette (Ctrl/Cmd+K): +3 screens (Status Management, Status
  Permissions, Website Features) and +3 high-frequency actions (Add website
  tutorial, Review work submissions, Open payment queue).

### APIs (additive — existing consumers unaffected)
- `/api/work-guideline/admin/stats`: +underReview, rejected, paid, gmail,
  card counts and a `paymentQueue` snapshot (approved rows incl.
  `approvedAt` derived from status history).
- `/api/admin/stats`: +newUsers (7-day) and +openReports counts.
- `/api/statuses` GET: +`publishingMode` in the response payload.

## [1.1.0] — 2026-12-10 — “Advanced Platform Features”

Five major feature groups integrated into the existing platform — additive
and backward-compatible, no existing feature removed or rebuilt. Runs on the
existing `settings_versions` KV convention (no SQL editor action required);
reference native-table migration ships at
`docs/sql-reference/2026-12-10-status-learninghub-pwa-reference.sql` (optional).

### 1. WhatsApp-style Status system
- Status Updates row at the top of Home with `ProfileAvatarWithStatus`
  (single-source ring logic: animated emerald ring unseen / muted ring seen /
  no ring expired; reduced-motion safe).
- Five publishing sources (StatusPublisher dialog): device-gallery photo or
  video via the existing upload route, existing platform media URL, YouTube
  link (watch/youtu.be/embed/shorts — validated), text status (700 chars,
  backgrounds, alignment) and external link.
- Full-screen viewer: per-item progress bars, auto-advance (images 5s, text
  6s, videos on their own duration, YouTube waits for the user), pause,
  mute, prev/next, keyboard nav, captions, owner/admin viewer list.
- Expiry: exactly 24h default (server-generated UTC timestamps), custom
  48h/3d/7d at publish, admin extend (1–168h) afterwards; expired statuses
  disappear from rows, viewers, rings and public APIs.
- Views: unique per (status, viewer); signed-in users by id, anonymous by
  hashed per-browser id (disclosed as approximate in the viewer list).
- Server-enforced permissions: admins always publish; members only via
  explicit admin grant (Admin → Statuses → Permissions with global switch,
  member search, grant/revoke). 403 on direct API calls without permission.
- Admin → Statuses: Active (extend/hide/delete/views), Expired & hidden
  (restore/delete), Permissions tab, publish dialog; realtime refresh events.

### 2. Website Features & Video Learning Hub
- Dashboard shows exactly ONE entry card ("Website Features — Explore
  Muxamil.co — Watch Videos"); no video listings on the homepage.
- Dedicated library view (sidebar: Website Features): search, featured
  video, category chips with counts, 16:9 grid, Recently added.
- Watch view: breadcrumb, responsive official YouTube player (nocookie),
  title/category/duration/views, creator credit, full description, chapters
  with timestamps, step-by-step instructions, important notes, helpful
  links, related guides, prev/next.
- YouTube hosting only — no tutorial video files stored; custom thumbnails
  and creator logos ride platform storage. Unavailable videos show the
  required fallback message.
- Admin → Website Features: full video CRUD with live URL validation +
  preview, thumbnail upload/paste, chapters/steps/notes/links editors,
  drafts, publish/unpublish, featured + display order, per-video view
  analytics; category manager (icons, order, publish) with 11 seeded
  defaults; safe category delete (videos keep running).

### 3. PWA / Install Muxamil App
- Upgraded manifest (official branding, maskable icon, app shortcuts,
  scope, standalone, theme colors) + appleWebApp metadata + themeColor.
- `usePwaInstall`: beforeinstallprompt capture, native prompt on click,
  accepted/dismissed outcomes surfaced honestly, installed-state detection,
  iOS Share → Add to Home Screen instructions instead of a fake button.
- Install card on the Dashboard and a Settings → App section.
- Service worker v3: cache-first only for content-hashed static assets
  (bounded 120 entries, versioned caches purged on activation), network-first
  documents with `/offline.html` fallback, `/api/*` and cross-origin traffic
  never intercepted or cached (tokens/messages/admin content stay out of
  the cache), skipWaiting + clients.claim for fresh deployments. Web Push
  behaviour unchanged.

### 4. Date-wise Posts Archive
- Feed filter chips: All Posts / Today's / Yesterday's / Select Date
  (calendar, 1990→today) / Clear filter.
- Pakistan Standard Time (Asia/Karachi): the picked PKT date is converted
  server-side to UTC boundaries; filtering happens in the database with the
  existing keyset pagination; browser timezone never used; likes, views,
  comments, pinned and permissions fully preserved.

### 5. Social video embedding in posts
- Admin post composer: optional "Add Video Link" (YouTube / Facebook /
  Instagram / Vimeo) with live validation + preview and optional custom
  thumbnail; flows through the existing publish/schedule/draft pipeline and
  the post edit dialog.
- Members see a lazy click-to-play 16:9 official embed inside the post with
  a graceful unavailable fallback + external link.
- Security: strict provider allowlist, embed URLs always generated
  server-side, no arbitrary iframe HTML accepted, CSP frame-src/img-src
  extended for exactly the official provider hosts (next.config.ts + proxy.ts).

### Quality
- 89 new unit tests (`scripts/test-new-features.ts`) covering YouTube
  parsing, the social-video allowlist, PKT boundary math, status validation
  and viewer-key privacy — all passing.
- New files: 0 TypeScript errors, 0 ESLint errors (the pre-existing
  codebase baseline of legacy lint findings is untouched).
- Docs: `docs/ADVANCED-FEATURES.md` (operation guide).

## [1.0.0] — 2026-10-02 — “Production Final”

The complete, hardened platform as shipped in the production ZIP.

### Platform
- Next.js 16 (App Router) + React 19 + TypeScript 5 + Tailwind CSS 4 +
  shadcn/ui (New York) SPA: landing / auth / 23 member views / 16 admin views (checkout experience added).
- Supabase data layer (Postgres + Auth + Storage), all access server-side
  via API routes (service key). Master schema:
  `supabase/migrations/2026-08-30-init-schema.sql` (idempotent).
- socket.io realtime sidecar (Bun) with polling fallback + scheduled-post
  publisher.
- WhatsApp-style member experience: feed (search/sort/pinned), threaded
  comments with mentions + likes, bookmarks, follows, notifications,
  verified-member communities with approval workflow, private admin↔member
  support chat, member DMs (media, voice notes, reactions, forward, search).
- Immersive cyberpunk storefront: categories, filters, featured grid,
  product pages with terms-gated downloads, wishlist, **professional
  checkout flow** (Buy Now → admin-configured payment methods with account
  details/QR → exact-amount instructions → Transaction ID + payment
  screenshot → under review → admin verification dialog → approve/reject
  with reason → customer notification → premium delivery screen → one-time
  authorized access to destination links + passwords, consume-once), order
  history with per-state actions, reviews, reports; chat-based inquiry
  ordering preserved as the secondary path.
- Projects section with YouTube facades; Explore (categories / posts /
  people); deep-linked post shares (`?post=<id>` dialog); CTA link manager
  with reachability probe + click tracking.
- Admin Control Center: dashboard KPIs, member management (verify/block),
  posts (drafts, scheduled, pin, real-vs-displayed counters), moderation,
  approvals, analytics (recharts), categories + banners, explore CMS,
  projects, links, messages oversight, store builder (products, bulk ops,
  branding incl. logo/banner/favicon swap, pages, categories, orders,
  analytics), follower display counter, site settings + audit log,
  AI reply generation (Gemini w/ z-ai fallback, clearly-labeled muxamil.ai).

### Security (programs sec-0…sec-5, prod-check-final, entsec-1)
- 3-layer CSRF (SameSite + Origin + double-submit token, constant-time).
- Per-request nonce CSP (`strict-dynamic`) + static header suite (HSTS, XCTO,
  XFO, CORP, COOP, Referrer-Policy, Permissions-Policy, no X-Powered-By).
- Account lockout (email-keyed, spray-resistant) + masked login audit events.
- Rolling 7-day sessions; role/status/pw_changed_at re-read server-side
  every request (instant revocation; password rotation kills old sessions).
- Admin anti-enumeration (404), timing-safe internal-key compare, request
  body cap (2 MiB), blocked HTTP methods, ref-id error correlation.
- Storage hardening: bucket allowlists, owner-prefixed paths, magic-byte
  upload sniffing, private bucket + signed URLs for chat media.
- Dependency pins (lodash/nanoid/postcss/engine.io advisories resolved);
  0 known critical/high in the production graph.
- Secrets untracked (`.env*` ignored, `.env.example` shipped).

### Packaging (this release)
- `scripts/`: setup, dev, build, deploy, backup, healthcheck,
  security-audit, package, verify-zip.
- `docs/`: SETUP, DEPLOYMENT, ARCHITECTURE, SECURITY, API, ENVIRONMENT,
  TROUBLESHOOTING, INCIDENT_RESPONSE (+ README, CHANGELOG, LICENSE,
  MANIFEST).
- `.env.example` completed (12 keys incl. `AI_MODEL`) + sidecar template.
- setup.sh fix (final re-pack): re-running setup after filling the root
  `.env` now re-mirrors the realtime sidecar `.env` when it still holds
  placeholders — previously the re-run left the template untouched and the
  documented "fill root, re-run setup" flow could start the sidecar with
  placeholder keys.

### Known limitations (documented, by design)
- No forgot-password / email-verification flows (password change in Settings).
- No email sending — notifications are in-app + realtime.
- No payment gateway — orders verified manually by admin (inquiry model).
- No automated test suite; QA is browser-E2E based.
- Admin 2FA must be enabled on the Supabase dashboard (manual).

## 2026-12-22 — Video embed playback follow-up

- Re-resolve saved social video metadata from the original URL at render time so posts created before newer embed adapters were added are not permanently stuck in external-link mode.
- Expand Facebook URL parsing to public share, reel, story, permalink, video, mobile/web host, and group-post forms.
- Add a rate-limited server-side resolver for official Meta oEmbed Video/Post and TikTok oEmbed results; only validated iframe URLs from the provider's own hosts are accepted.
- Resolve Facebook/TikTok short-form embeds after the user presses Play, avoiding automatic oEmbed traffic for every feed card.
- Clarify that 147 recognized URL domains are not 147 guaranteed inline players; provider-side privacy, region, login, and embedding restrictions remain authoritative.
