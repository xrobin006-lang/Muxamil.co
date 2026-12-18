# DELIVERY REPORT — Learning Hub, Video Ecosystem & Premium PWA (v1.3.0)

Date: 2026-12-13 · Scope: upgrade of the EXISTING platform (no rebuild).
Baseline: v1.2.0 (commit `7a6e954`), production https://muxamil-co.vercel.app/.

---

## 1. Audit findings (what existed before)

- Dashboard: feed view with StatusRow → Welcome → filters → one Website
  Features entry card → one Install card → date filter → posts; a Learning
  Hub library view (featured hero + 3-column thumbnail grids + “Recently
  added”); a watch page with a plain YouTube iframe (no player API, no error
  handling, no resume); complete admin management (videos/categories, drafts,
  featured, ordering, thumbnail upload) over the KV store
  (`mux:wf_*` in `settings_versions`).
- PWA: `site.webmanifest` + legacy `manifest.json` (disagreeing theme colors),
  `sw.js` v3 (safe caching + push), `use-pwa-install` hook (correct capture
  logic, two competing instances), an install card with honest iOS handling.
- YouTube: strict URL validation in `src/lib/youtube.ts`; all embeds on
  youtube-nocookie; app-level `Referrer-Policy: strict-origin-when-cross-origin`.

## 2. Root causes identified

1. **PWA was never installable — the actual installation problem (spec §26).**
   `useServiceWorker` existed but no component ever called it, so `sw.js`
   never registered. Without a service worker, no browser offers
   `beforeinstallprompt`. FIXED: wired into both entry paths (commhub-app +
   work-guideline page). Browser-verified: SW registers and activates at
   scope `/`.
2. **Error 153 exposure**: one YouTube embed (project-view) was missing
   `referrerPolicy`; the manifest pair disagreed (`#059669` vs `#7c3aed`) and
   viewport theme-color mismatched. All fixed (see §7).
3. **Player gaps**: the old player was a bare iframe — no official IFrame
   Player API (so no typed errors, no retry, no seek for chapters, no resume,
   no speed control). Replaced by the hybrid player (§3 below).
4. **No credentials exist** for Cloudflare Stream / Bunny Stream (verified —
   no env vars). Per spec §8.2 the integration is built honestly gated: the
   admin UI reports “not configured” and YouTube uploads keep working. No
   fake upload success anywhere.

## 3. Improvements implemented (fully functional)

**Premium Dashboard (§4)** — Learning Hub card (charcoal + purple aurora,
animated border glow, pulsing play badge, staggered entrances, spec text,
“Watch Tutorials →”); install card on the new singleton controller with six
accurate states, native prompt, iOS/in-app-browser guidance, install
analytics. Placement exactly per §4.4; all CSS-only, reduced-motion honored.

**Library (§5/§6)** — single-column rows; deterministic smart-icon engine
(title/category/feature/tags; admin image > admin icon > smart > default);
search across titles/descriptions/categories/feature/tags; category chips
with counts; Saved filter; Clear all filters; My Learning Progress (real
data) + Continue learning rails.

**Viewing (§7/§10/§11)** — HybridPlayer (YouTube IFrame API / hosted provider
iframe), click-to-load facade, error taxonomy with bounded retry + backoff,
Retry/Reload, Continue Watching (periodic + pause + visibility + navigation
saves, server-throttled), resume badge, Start Again, speed 0.5x–2x persisted,
click-to-seek chapters, Save for Later, optional feedback, related (curated
first), prev/next.

**Hybrid hosting (§8)** — Bunny Stream (selected; $0.01/GB storage, $0.03/GB
Asia delivery, $1/mo min — sources: bunny.net/pricing/stream, verified
2026-12-13) with Cloudflare Stream alternate ($5/1,000 stored min prepaid +
$1/1,000 delivered — developers.cloudflare.com/stream/pricing). Signed
one-time upload tickets; provider verification before the source swaps;
previous source kept until the replacement is confirmed.

**Admin (§24 + §18/§19/§20)** — full form (source/artwork/chapters/subtitles/
related/tags/feature/scheduling), Analytics tab, Video health tab with
recheck (a failed network probe never marks broken), Feedback tab, scheduled
publishing (server-side only; cron every 5 min; guarded re-read at flip
time), “New tutorial published” notifications through the EXISTING system
with `/?tutorial=<slug>` deep links (commhub-app handles them).

**Subtitles (§14)** — admin uploads VTT or SRT; SRT is converted server-side
(`src/lib/learning/subtitles.ts`, unit-tested) and stored as VTT.

## 4. Files modified / created / deleted

**Created (17):** `src/lib/learning/{icons.ts, icon-component.tsx,
learning-store.ts, subtitles.ts, yt-errors.ts}` · `src/lib/video-hosting.ts`
· `src/lib/pwa-install.ts` · `src/app/api/learning/{progress,bookmarks,
feedback}/route.ts` · `src/app/api/admin/{learning,hosted-video}/route.ts` ·
`src/app/api/cron/publish-tutorials/route.ts` · `src/app/api/pwa/events/route.ts`
· `src/components/app/components/{tutorial-row.tsx, hybrid-player.tsx}` ·
`scripts/test-learning-hub.ts` · `docs/sql-reference/2026-12-13-learninghub-upgrade-reference.sql`
· `vercel.json`.

**Modified (21):** dashboard/library/watch/admin views + the two cards;
`wf-store.ts` (additive fields: source, artwork, tags, related, publishAt,
subtitles, featureName — old records keep working unchanged); `wf-dto.ts`;
`types.ts`; `realtime.ts` (new_tutorial deep link); `commhub-app.tsx` (deep
links + SW mount); `work-guideline-page.tsx` (SW mount); `use-service-worker.ts`;
`upload/route.ts` (wf-media/wf-subtitle, admin-only, SRT→VTT); website-features
routes (progress/bookmarks ride-along, curated related, start events);
`globals.css` (mux-* animation suite); `next.config.ts` + `proxy.ts` (CSP
frame-src for hosted players); `site.webmanifest` + `manifest.json` (theme
alignment); `layout.tsx` (viewport theme); `project-view.tsx` (referrerPolicy);
`.env.example` (new env names, documented); `CHANGELOG.md`.

**Deleted (1):** `src/hooks/use-pwa-install.ts` — replaced by the centralized
singleton controller (`src/lib/pwa-install.ts`); its only two importers
(install card ×2 contexts) were migrated. No functionality lost — the
controller is a strict superset.

## 5. Database changes

Zero DDL (live project accepts none — established KV convention). New KV
namespaces: `mux:wf_progress:<user>:<slug>`, `mux:wf_bookmark:<user>:<slug>`,
`mux:wf_feedback:<slug>:<user>`, `mux:wf_event:<id>`, `mux:wf_health:<slug>`,
`mux:pwa_event:<id>` — all additive; nothing existing rewritten or deleted.
Reference-only SQL migration `2026-12-13-learninghub-upgrade.sql` ships for
the day DB access exists (includes RLS: user-scoped progress/bookmarks/
feedback, no direct event/health reads). Not applied — not required; the KV
store is the source of truth either way.

## 6. Video hosting status

- YouTube: fully functional (default source; unchanged for every existing
  tutorial). Validation preserved; embeds hardened (referrerPolicy).
- Selected provider: **Bunny Stream** (pricing verified; Pakistan is NOT
  listed as its own region on bunny.net — Asia & Oceania $0.03/GB is the
  nearest published tier; flagged for confirmation with support).
- Direct upload: **implemented but requires external configuration** — set
  `VIDEO_PROVIDER=bunny`, `BUNNY_API_KEY`, `BUNNY_LIBRARY_ID` (or the
  Cloudflare pair). Until then the admin form shows the honest
  “not configured” state; no upload is faked.
- Playback recovery: implemented (typed errors, bounded retry, Retry/Reload).
- Remaining: real credentials + one live upload/verify on production.

## 7. PWA status

- Manifests aligned (official icons 192/512 + maskable, standalone, theme
  `#7c3aed`); viewport theme-color updated; CSP extended for hosted players.
- Install controller: single instance, native prompt, six states, honest
  fallbacks. Install analytics (7 events) through the existing KV store.
- **Actual installation testing**: code-level verified in a real headless
  Chromium — service worker registers and activates at scope `/`, manifests
  serve 200, all endpoints behave (401 on protected routes; honest cron skip
  without CRON_SECRET). Device-level testing (Android Chrome prompt, iOS
  Safari A2HS, in-app browsers) requires the production deployment — honestly
  classified as **pending production/device testing**.

## 8. Testing results (honest classification)

**Fully implemented and tested (code-level):** build (`next build` ✓),
`tsc --noEmit` ✓, eslint ✓ (3 pre-existing errors in untouched feed-view
code at HEAD — preserved per the no-modification rule), 41/41 unit tests
(icon engine incl. every spec §5.4 example, SRT→VTT, error taxonomy, URL
validation), browser smoke test (rendering, SW registration+activation,
manifests, public/protected endpoints, bundle contains every new feature).

**Implemented but requires external configuration:** direct video uploads
(provider credentials), scheduled publishing on Vercel (set `CRON_SECRET`;
the route honestly skips until then).

**Partially implemented (by design, honestly):** hosted-video subtitles
render through the provider player (files stored + documented); AI Learning
Assistant intentionally NOT activated (future module per §23 — no fake AI).

**Pending production/device testing:** real-device install prompts, real
Supabase data flows (sandbox uses placeholder credentials — no real
accounts/data can exist here), provider upload on production.

## 9. Remaining requirements

1. Set provider credentials (`BUNNY_API_KEY`+`BUNNY_LIBRARY_ID` or
   `CLOUDFLARE_API_TOKEN`+`CLOUDFLARE_ACCOUNT_ID`; optional `VIDEO_PROVIDER`).
2. Set `CRON_SECRET` (openssl rand -hex 32) to activate the Vercel cron.
3. Deploy to Vercel; run the device test matrix (§38 G: Android Chrome,
   desktop Chromium, iOS Safari guidance, in-app browsers).
4. Verify one real direct upload end-to-end; verify scheduled publish fires.
5. Optional: confirm Bunny’s Pakistan region classification with support.

## 10. Production deployment readiness

Ready to deploy. Required steps: environment variables above (all documented
in `.env.example` — names only, never values); no SQL to run; `vercel.json`
adds the cron. Every changed surface is additive; every existing feature,
record, URL and artwork is preserved (verified: no existing tutorial record
is rewritten — old rows render identically through `normalizeSource`/
`activeSourceOf`).
