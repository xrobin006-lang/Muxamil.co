# Environment Variables — Muxamil.co (CommHub)

Template: [`.env.example`](../.env.example) (placeholders + generation
commands). Real values live **only** in untracked `.env` files.

## Root `.env` — application and feature variables

| Key | Required | Used in | Notes |
|---|---|---|---|
| `SESSION_SECRET` | ✅ | `src/lib/auth.ts`, `src/lib/admin-auth.ts`, sidecar | JWT cookie signing; application rejects values shorter than 32 bytes. Generate with `openssl rand -hex 32`. Rotate → all sessions die (see INCIDENT_RESPONSE.md). |
| `INTERNAL_API_KEY` | ✅ | `src/lib/realtime.ts`, sidecar control API | Server-only 32+ byte key; protects public `POST /broadcast` with a timing-safe comparison. `openssl rand -hex 32`. Never expose as `NEXT_PUBLIC_*`. |
| `REALTIME_SERVICE_URL` | ✅ for remote realtime | `src/lib/realtime.ts` | Server-only base URL for the same public HTTPS sidecar origin used by the socket client; Vercel posts to the key-protected `/broadcast` route. Self-hosted defaults to loopback `:3004`. |
| `NEXT_PUBLIC_REALTIME_URL` | self-hosted default / required for remote realtime | `src/hooks/use-realtime.ts` | Self-hosted default is `/?XTransformPort=3003`; Vercel requires the sidecar's public HTTPS origin to be set before building. |
| `REALTIME_ALLOWED_ORIGINS` | sidecar | `mini-services/realtime-service/index.ts` | Exact comma-separated browser origins; no wildcard Vercel domains. |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | `src/lib/supabase.ts` (requireEnv), sidecar (as `SUPABASE_URL`) | Supabase project URL. **Inlined at build time.** |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ✅ | `src/lib/supabase.ts` | publishable/anon key. **Inlined at build time.** RLS makes it safe to expose. |
| `SUPABASE_SECRET_KEY` | ✅ | `src/lib/supabase.ts`, `src/lib/admin-auth.ts`, sidecar | service-role key — **server-side only, never `NEXT_PUBLIC_`**. |
| `ADMIN_BOOTSTRAP_EMAIL` | first-run bridge | `src/lib/provision.ts`, `src/lib/admin-auth.ts` | admin identity for privileged-field updates (verify/block). |
| `ADMIN_BOOTSTRAP_PASSWORD` | first-run bridge | same | keep in sync with the Supabase Auth password. |
| `NEXT_PUBLIC_SITE_URL` | ✅ (prod SEO) | `src/app/layout.tsx` metadataBase, OG/Twitter URLs | e.g. `https://muxamil.co`. **Inlined at build time.** |
| `WORK_GUIDELINE_DATABASE_URL` | required when Work Guideline is enabled | `prisma/work-guideline.prisma` | PostgreSQL Transaction Pooler URL for the same Muxamil Supabase project. |
| `WORK_GUIDELINE_DIRECT_URL` | required for Work Guideline Prisma tooling | `prisma/work-guideline.prisma` | Direct or Session Pooler URL for that same project. |
| `VAPID_PUBLIC_KEY` | required for device push | `src/lib/push.ts` | Public Web Push application key; also returned by the signed-in `/api/push/vapid-key` endpoint. |
| `VAPID_PRIVATE_KEY` | required for device push | `src/lib/push.ts` | Secret Web Push key; server-side only, never add `NEXT_PUBLIC_`. |
| `VAPID_SUBJECT` | optional for device push | `src/lib/push.ts` | Contact URI such as `mailto:support@muxamil.co`. |
| `DATABASE_URL` | dev tooling | `prisma/schema.prisma` | `file:./db/custom.db` — legacy local SQLite only; **production data is Supabase**. |
| `AI_API_KEY` | optional | `src/lib/ai.ts` | Google Gemini key; empty → AI features degrade (z-ai fallback covers restricted regions). |
| `AI_MODEL` | optional | `src/lib/ai.ts:17` | default `gemini-3.6-flash`. |

## Dependency lockfile discipline

- The root app uses `package-lock.json`; the realtime sidecar uses `mini-services/realtime-service/bun.lock` with Bun 1.4.5.
- Keep security overrides and lockfiles in sync. The release CI runs `npm audit --audit-level=moderate`, `npm ci`, `bun install --frozen-lockfile`, checks for lockfile drift, and compiles/smoke-tests the sidecar before the Next.js production build.
- The narrowly scoped `refresh-lockfiles.yml` workflow on the repair branch updates only these two lockfiles after compatible security fixes and a clean npm audit. It does not push to `main` or the Production branch.
- Do not use `npm audit fix --force` or broad major upgrades as a shortcut; review dependency API changes separately.

## Sidecar `mini-services/realtime-service/.env` — core keys

Same directory as `index.ts`. **Values must mirror the root `.env`.**

| Key | Mirrors |
|---|---|
| `SESSION_SECRET` | root `SESSION_SECRET` (verifies app sessions and signs the derived realtime ticket key) |
| `INTERNAL_API_KEY` | root `INTERNAL_API_KEY` (guards public `/broadcast` and private loopback `:3004`) |
| `SUPABASE_URL` | root `NEXT_PUBLIC_SUPABASE_URL` |
| `SUPABASE_SECRET_KEY` | root `SUPABASE_SECRET_KEY` |
| `REALTIME_ALLOWED_ORIGINS` | Exact origins permitted to open socket connections; configure for the sidecar host. |

Template: [`mini-services/realtime-service/.env.example`](../mini-services/realtime-service/.env.example).
`scripts/setup.sh` creates it automatically from the root values.

## Critical behaviors

1. **`NEXT_PUBLIC_*` is baked into the client bundle at BUILD time.** Changing
   these after `next build` has no effect until you rebuild. Fill `.env`
   **before** `bash scripts/build.sh` (the script refuses placeholder values).
2. **Fail-fast**: `requireEnv` throws
   `[config] Missing environment variable <NAME>` on first use — if every API
   route 500s, an env key is missing/empty.
3. **Socket authentication**: browser clients obtain a 60-second, audience-restricted ticket from `/api/realtime/token`. The app session cookie remains host-only and is not sent to the sidecar. Keep `SESSION_SECRET` synchronized on the web app and sidecar; the realtime ticket signing key is domain-separated from the session-cookie signing key.
4. **Framework vars** (`NODE_ENV`, `PORT`, `HOSTNAME`) control the standalone
   server (`PORT=8080 bun .next/standalone/server.js`).
4. Node-internal vars sometimes seen in audits (`NODE_*`, `WS_NO_*`, `DEBUG`)
   come from the runtime / socket.io internals, not this app.

## Generation quick-reference

```bash
openssl rand -hex 32                 # SESSION_SECRET / INTERNAL_API_KEY
npx web-push generate-vapid-keys    # VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY
# Supabase keys: Dashboard → Settings → API
# Gemini key:    https://aistudio.google.com/apikey
```

## Local standalone startup

`npm run start` uses `scripts/start-standalone.mjs`, which loads Next.js-compatible
root environment files (including `.env.local`) before importing the standalone
server. Variables already injected by the hosting platform take precedence over
file values. This avoids the common Windows/local-production issue where
`.env.local` exists but a bare `node .next/standalone/server.js` process does not
see it. For self-hosted production, keep `.env` as the documented source of truth
and use the deployment script/systemd environment described in `DEPLOYMENT.md`.

## Precedence (Next.js)

Next.js environment-file precedence applies: `.env.local` takes precedence over
`.env` (except in test mode). Keep **one** source of truth; a stray `.env.local`
can silently override `.env`.
