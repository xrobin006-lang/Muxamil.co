> **Historical source-package note (superseded 15 Dec 2026):** this file contains older inventory and database notes. For the current consolidated migration order, shared-template dependencies, lockfile status and release gates, use `docs/RELEASE-READINESS.md`, `docs/LOCKFILE-BOOTSTRAP.md`, and `MANIFEST.md`. Do not apply historical SQL lists in this file without checking the current active migrations.

# Muxamil.co (CommHub) — Complete Source Package

**Packaging date:** 2026-12-10
**Version:** 1.1.0 ("Advanced Platform Features" — see CHANGELOG.md)
**Archive:** `MUXAMIL-CO-COMPLETE-SOURCE-2026-12-10.zip`

---

## 1. What this is

The complete, latest source code of the Muxamil.co platform — the existing
production website **plus** the six major upgrades integrated on 2026-12-10:

1. WhatsApp-style Status system (24h, five publishing sources, full-screen viewer)
2. Website Features & Video Learning Hub (YouTube-hosted video guides)
3. PWA / "Install Muxamil App" (manifest, offline fallback, install UX)
4. Date-wise Posts Archive (Pakistan Standard Time)
5. Social video embedding in the official post editor
6. Full admin management + media integration for all of the above

Existing functionality (authentication, profiles, Dashboard, posts & media,
Master Chat, notifications & realtime, communities, Projects & Explore,
Muxamil Store, Work Guideline, the complete existing Admin Panel) is included
unchanged. Everything is additive and backward-compatible — details in
`DELIVERY-REPORT.md` (section 24) and `docs/ADVANCED-FEATURES.md`.

## 2. Technology stack

- **Framework:** Next.js 16.4 (App Router, `output: standalone`) + React 19
- **Language:** TypeScript 5 (strict)
- **Styling:** Tailwind CSS 4 + shadcn/ui (New York) + lucide-react
- **State:** Zustand 5 (view store) — single-route SPA (`/`) with 99+ API routes
- **Data:** Supabase (Postgres + Auth + Storage) — all access server-side via
  API routes using the service-role key
- **Realtime:** socket.io sidecar (Bun) + polling fallback
- **Auth:** JWT cookie session (`jose`), CSRF double-submit token, nonce CSP
- **PWA:** manifest + service worker (web push, offline fallback)
- **Package manager:** Bun 1.1+ (or Node 20+ / npm — both work)

## 3. Folder structure

```
MUXAMIL-CO-COMPLETE-SOURCE/
├── .env.example                  ← REQUIRED env template (placeholders only)
├── .gitignore
├── bun.lock                      ← original lockfile (dependency versions unchanged)
├── package-lock.json             ← npm lockfile (regenerated from the same package.json; no version changes)
├── package.json
├── next.config.ts / tsconfig.json / tsconfig.scoped.json
├── eslint.config.mjs / postcss.config.mjs / tailwind.config.ts / components.json
├── Caddyfile / LICENSE / next-env.d.ts
├── README.md + README.txt + MANIFEST.md + CHANGELOG.md
├── DELIVERY-REPORT.md            ← 28-point report for the 2026-12-10 upgrades
├── ADVANCED-FEATURES.md          ← operation guide for the new features
├── docs/                         ← API, ARCHITECTURE, DEPLOYMENT, ENVIRONMENT,
│                                    INCIDENT_RESPONSE, SECURITY, SETUP,
│                                    TROUBLESHOOTING, WORK-GUIDELINE-INTEGRATION
├── prisma/                       ← legacy dev schemas (SQLite; production data is Supabase)
├── supabase/migrations/          ← active SQL migrations only; historical/reference SQL is in docs/sql-reference/
├── db/custom.db                  ← 0-row legacy dev DB (empty tooling shell; no records)
├── src/
│   ├── app/                      ← pages, /work-guideline sub-app, 106 API routes
│   │   └── api/                  ← auth, posts, statuses*, website-features*,
│   │                                 admin/*, store, dm, chat, work-guideline/*, …
│   ├── components/               ← app views (member + admin), UI kit, wg-ui, work-guideline
│   │   └── app/components/       ← status system, learning hub, PWA cards, social embed,
│   │                                 post-card, media-renderer, chat components, …
│   ├── hooks/                    ← use-realtime, use-pwa-install, use-mobile, use-toast, wg/
│   ├── lib/                      ← auth, supabase, stores (status/wf/compat), validators,
│   │                                 youtube/pkt/social-video parsing, push, realtime, …
│   ├── stores/                   ← app-store (view state), presence-store
│   └── proxy.ts                  ← per-request security proxy (CSP nonce, CSRF, origin checks)
├── mini-services/realtime-service/ ← socket.io sidecar (+ .env.example)
├── public/                       ← icons, official branding, manifest, sw.js, offline.html, robots
├── scripts/                      ← setup.sh, build.sh, deploy.sh, QA, security-audit,
│                                    test-new-features.ts (89 unit tests), migration tools
└── upload/                       ← 5 dev-era sample media files (4.8 MB; shipped for
                                     completeness, documented in MANIFEST.md — safe to delete)
```

## 4. Installation

Prerequisites: Bun 1.1+ (or Node 20+ / npm), a Supabase project.

```bash
# 1. install dependencies (original versions — do not upgrade during setup)
bun install                # or: npm ci / npm install

# 2. create .env from the template and fill in real values
cp .env.example .env       # then edit — see "Environment variables" below
#    (bash scripts/setup.sh does this and generates the two app secrets)

# 3. build & run
bun run dev                # development:  http://localhost:3000
# production:
bun run build              # or: npm run build
bash scripts/deploy.sh     # or: bun .next/standalone/server.js

# 4. realtime sidecar (optional but recommended)
cd mini-services/realtime-service
cp .env.example .env       # mirror the root .env values
bun index.ts               # sockets :3003, control API :3004
```

## 5. Environment variables

**Required (root `.env`):**

| Name | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable/anon key (safe to expose; RLS protects it) |
| `SUPABASE_SECRET_KEY` | service-role key — server-side only, NEVER expose |
| `SESSION_SECRET` | JWT cookie signing (`openssl rand -hex 32`) |
| `INTERNAL_API_KEY` | shared secret guarding the sidecar control API |
| `NEXT_PUBLIC_SITE_URL` | canonical site URL for SEO/meta |

**Optional:** `ADMIN_BOOTSTRAP_EMAIL/PASSWORD` (first-run admin bridge),
`VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT` (web push),
`AI_API_KEY / AI_MODEL`, `YOUTUBE_API_KEY` (Work Hub video metadata),
`REALTIME_SERVICE_URL`, `SUPABASE_STORAGE_BUCKET`, `DATABASE_URL` /
`WORK_GUIDELINE_DATABASE_URL` (legacy dev SQLite only), `LEGACY_*` (one-off
migration script only). All names with placeholder examples are in
`.env.example` — full reference: `docs/ENVIRONMENT.md`.

## 6. Database & Supabase configuration

- **Already used by the app (no action needed):** the `mux_*` tables created
  by `supabase/migrations/2026-08-30-init-schema.sql` (profiles, posts,
  attachments, categories, communities, conversations, messages,
  notifications, reports, site settings …) plus `feature_flags`,
  `settings_versions` (shared-project KV), `wg_*` Work Hub tables
  (`2026-11-21-work-guideline-integration.sql`), and Storage buckets
  `mux-avatars`, `mux-post-images`, `mux-post-videos`, `mux-post-documents`,
  `mux-message-attachments` (public) and `wg-private` (Work Hub files).
- **Reference / optional migrations included:**
  - `2026-08-30-init-schema.sql` — idempotent master schema (+ seed + buckets)
  - `docs/sql-reference/2026-08-30-pending-features-reference.sql` — historical mixed-readiness SQL reference; do not apply
  - `2026-09-05-followers-push.sql` — OBSOLETE (kept for reference; do not apply)
  - `2026-11-21-work-guideline-integration.sql` — Work Hub tables
  - `2026-12-10-status-learninghub-pwa.sql` — REFERENCE ONLY native-table proposals
    for the new features (with RLS statements). **Not required to run** — the
    new Status system / Learning Hub / post video links operate on the
    existing `settings_versions` KV store (`mux:status:*`, `mux:wf_*`,
    `mux:post_video:*` sections) so they work without any SQL editor access.
- **Requires manual execution:** only the optional files above, at your
  discretion — see each file's header. The init schema is expected to exist
  on the live project already.
- **NOT included in this ZIP:** remote Supabase data, Vercel environment
  variables, or Supabase Storage files. You must point `.env` at your own
  Supabase project (or restore one from these migrations).

## 7. Verification targets (all included)

Auth & profiles · Dashboard & navigation · posts & media · Master Chat ·
notifications & realtime · communities · Projects & Explore · Muxamil Store ·
Work Guideline · existing Admin Panel · Status system ·
ProfileAvatarWithStatus · Status viewer/publisher/permissions/moderation ·
Website Features Learning Hub · video library + watch pages · admin video
management · YouTube integration · PWA + install UX · service worker +
offline fallback · date-wise posts archive · social video embedding · all
supporting APIs/validators/backend integrations. Each is listed with file
paths in DELIVERY-REPORT.md §21–22.

## 8. Testing what was packaged

```bash
npx tsx scripts/test-new-features.ts   # 89 unit tests (new feature logic)
npx tsc --noEmit                       # typecheck (0 errors)
npx eslint src/                        # legacy findings exist; new files are clean
npm run build                          # production build (172 routes)
```

Verified on 2026-12-10 in a clean sandbox: build passed, runtime smoke
passed (see DELIVERY-REPORT.md §23). Not independently tested in this
package: real-device install prompts and live Supabase round-trips.

## 9. Known limitations

- KV store list reads cap at 500–1000 rows per collection (fine at current
  scale; the optional native migration removes the ceiling).
- Anonymous viewer identification is per-browser (hashed), not per-person —
  by design and disclosed in the UI.
- YouTube status items do not auto-advance (official player controls stay
  usable); Instagram/Facebook embeds depend on provider policies (fallback
  card included).
- The `db/custom.db` file is an empty (0-row) legacy dev shell — production
  data lives in Supabase; nothing private is shipped.

## 10. Security note

This archive contains **no secrets**: no `.env` files, no API keys, no
service-role keys, no passwords, no tokens, no certificates, no production
data, no private backups. Only `.env.example` templates with placeholders are
included. Anyone using this package must supply their own Supabase project,
VAPID keys and app secrets. Real secrets and production data were
intentionally excluded; if you find something that looks like a credential,
treat it as a placeholder and report it.
