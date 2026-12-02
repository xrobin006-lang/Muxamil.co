# Environment Variables — Muxamil.co (CommHub)

Template: [`.env.example`](../.env.example) (placeholders + generation
commands). Real values live **only** in untracked `.env` files.

## Root `.env` — 12 core keys + Work Hub & optional keys

| Key | Required | Used in | Notes |
|---|---|---|---|
| `SESSION_SECRET` | ✅ | `src/lib/auth.ts`, `src/lib/admin-auth.ts`, sidecar | JWT cookie signing. `openssl rand -hex 32`. Rotate → all sessions die (see INCIDENT_RESPONSE.md). |
| `INTERNAL_API_KEY` | ✅ | `src/lib/realtime.ts`, sidecar control API | Next.js ↔ sidecar shared secret. `openssl rand -hex 32`. |
| `REALTIME_SERVICE_URL` | ✅ | `src/lib/realtime.ts` | Control API base, default `http://localhost:3004`. |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | `src/lib/supabase.ts` (requireEnv), sidecar (as `SUPABASE_URL`) | Supabase project URL. **Inlined at build time.** |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ✅ | `src/lib/supabase.ts` | publishable/anon key. **Inlined at build time.** RLS makes it safe to expose. |
| `SUPABASE_SECRET_KEY` | ✅ | `src/lib/supabase.ts`, `src/lib/admin-auth.ts`, sidecar | service-role key — **server-side only, never `NEXT_PUBLIC_`**. |
| `ADMIN_BOOTSTRAP_EMAIL` | first-run bridge | `src/lib/provision.ts`, `src/lib/admin-auth.ts` | admin identity for privileged-field updates (verify/block). |
| `ADMIN_BOOTSTRAP_PASSWORD` | first-run bridge | same | keep in sync with the Supabase Auth password. |
| `NEXT_PUBLIC_SITE_URL` | ✅ (prod SEO) | `src/app/layout.tsx` metadataBase, OG/Twitter URLs | e.g. `https://muxamil.co`. **Inlined at build time.** |
| `DATABASE_URL` | dev tooling | `prisma/schema.prisma` | `file:./db/custom.db` — legacy local SQLite only; **production data is Supabase**. |
| `AI_API_KEY` | optional | `src/lib/ai.ts` | Google Gemini key; empty → AI features degrade (z-ai fallback covers restricted regions). |
| `AI_MODEL` | optional | `src/lib/ai.ts:17` | default `gemini-3.6-flash`. |

### Work Hub (Work Guideline) — required for the Work Hub database

| Key | Required | Used in | Notes |
|---|---|---|---|
| `WORK_GUIDELINE_DATABASE_URL` | ✅ for Work Hub | `prisma/work-guideline.prisma` → `src/lib/wg/db.ts` | Pooler URI of the **same** Supabase project as the main app (the `wg_*` tables live in the same Postgres). Session Pooler (port 5432) or Transaction Pooler (port 6543 — `pgbouncer=true` and sensible pool timeouts are appended automatically by the app when missing). **Server-side only — never `NEXT_PUBLIC_`.** |
| `WORK_GUIDELINE_DIRECT_URL` | ✅ for migrations | `prisma/work-guideline.prisma` | Direct/pooler URI used by Prisma migrations. Use the same pooler URI for local setups. |

**Do not run `prisma db push` or `db reset` against these** — the `wg_*` tables are managed by `supabase/migrations/2026-11-21-work-guideline-integration.sql` (see `docs/WORK-GUIDELINE-INTEGRATION.md`).

### Optional feature keys

| Key | Required | Used in | Notes |
|---|---|---|---|
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | optional | `src/lib/push.ts` | Web Push keys (`npx web-push generate-vapid-keys`). Empty → push silently disabled. `VAPID_SUBJECT` defaults to `mailto:support@muxamil.co`. |
| `YOUTUBE_API_KEY` | optional | `src/lib/wg/video.ts` | YouTube Data API v3 key for tutorial video metadata. Empty → keyless heuristics. |
| `PASSWORD_RESET_MODE` | optional | `src/lib/wg/auth.ts` | Work Hub password-reset delivery. `email` (DEFAULT, recommended — requires SMTP on the Supabase project, see below) or `inline` (**dev/sandbox only** — returns the recovery code in the API response; never enable on a public deployment). |
| `SUPABASE_STORAGE_BUCKET` | optional | `src/lib/wg/supabase.ts` | Work Hub private storage bucket, default `wg-private`. |

### Supabase SMTP — required for password-reset emails

The Work Hub forgot-password flow (default `PASSWORD_RESET_MODE=email`) calls
Supabase Auth's `POST /auth/v1/recover`, which makes **Supabase itself** send
the recovery email. No SMTP credentials are stored in this app — the mail
transport is configured entirely on the Supabase project:

1. Supabase Dashboard → your project → **Project Settings → Authentication →
   SMTP Settings**.
2. Enable **Custom SMTP** and fill in: host, port (587 for STARTTLS / 465 for
   SSL), username, password, minimum message interval as low as allowed, and
   the **Sender email** (a verified address on your provider, e.g.
   `no-reply@muxamil.co`).
3. Save, then use the **"Send test email"** button in the same panel to
   confirm delivery before deploying.

Why this matters:

- Without custom SMTP, Supabase falls back to its **built-in mailer with a
  hard 2 emails/hour rate limit and no delivery guarantees** — production
  password resets will silently not arrive. Configure real SMTP before
  enabling public sign-in.
- The app's response for unknown vs. known emails is identical either way
  (`emailSent: true`, generic message) — that is intentional
  (no account-existence oracle), so **delivery, not the API response, is the
  signal to verify**: request a reset for a real Work Hub account and confirm
  the email arrives.
- `PASSWORD_RESET_MODE=inline` bypasses SMTP entirely but is for local
  development only (account-takeover risk — see SECURITY.md).

## Sidecar `mini-services/realtime-service/.env` — 4 keys

Same directory as `index.ts`. **Values must mirror the root `.env`.**

| Key | Mirrors |
|---|---|
| `SESSION_SECRET` | root `SESSION_SECRET` (verifies client cookies) |
| `INTERNAL_API_KEY` | root `INTERNAL_API_KEY` (guards :3004) |
| `SUPABASE_URL` | root `NEXT_PUBLIC_SUPABASE_URL` |
| `SUPABASE_SECRET_KEY` | root `SUPABASE_SECRET_KEY` |

Template: [`mini-services/realtime-service/.env.example`](../mini-services/realtime-service/.env.example).
`scripts/setup.sh` creates it automatically from the root values.

## Critical behaviors

1. **`NEXT_PUBLIC_*` is baked into the client bundle at BUILD time.** Changing
   these after `next build` has no effect until you rebuild. Fill `.env`
   **before** `bash scripts/build.sh` (the script refuses placeholder values).
2. **Fail-fast**: `requireEnv` throws
   `[config] Missing environment variable <NAME>` on first use — if every API
   route 500s, an env key is missing/empty.
3. **Framework vars** (`NODE_ENV`, `PORT`, `HOSTNAME`) control the standalone
   server (`PORT=8080 bun .next/standalone/server.js`).
4. Node-internal vars sometimes seen in audits (`NODE_*`, `WS_NO_*`, `DEBUG`)
   come from the runtime / socket.io internals, not this app.

## Generation quick-reference

```bash
openssl rand -hex 32                 # SESSION_SECRET / INTERNAL_API_KEY
# Supabase keys: Dashboard → Settings → API
# Work Hub DB:   Dashboard → Settings → Database → Connection string → Pooler
#                (same project as the main app; see docs/WORK-GUIDELINE-INTEGRATION.md)
# Gemini key:    https://aistudio.google.com/apikey
# VAPID keys:    npx web-push generate-vapid-keys
```

## Precedence (Next.js)

`.env.local` > `.env` — keep **one** source of truth (the setup script only
manages `.env`; a stray `.env.local` can silently override it).
