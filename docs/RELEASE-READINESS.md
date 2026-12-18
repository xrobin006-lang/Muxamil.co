# Release readiness and database prerequisites

## Verdict

This is a consolidated source-repair candidate, **not a certified production release**. The source and migrations can be reviewed offline, but dependency registry access, the production Supabase schema, third-party credentials, and real browser/device sessions are outside this archive. Complete the release gates in `scripts/verify-release.ps1` and the read-only database checks below before deployment.

## Active SQL files

Apply to a new dedicated Supabase project only after backup/staging rehearsal, in timestamp order:

1. `supabase/migrations/2026-08-30-init-schema.sql` — base CommHub `mux_*` schema, indexes, RLS, triggers and five original Storage buckets.
2. `supabase/migrations/2026-11-21-work-guideline-integration.sql` — Work Guideline `wg_*` schema and private upload bucket. Required when Work Guideline is enabled.
3. `supabase/migrations/2026-12-15-commhub-runtime-requirements.sql` — runtime additions required by the current source: `mux_profiles.banner_url`, complete `mux_notification_prefs` fields, AI engagement/reaction tables, and the public `mux-banners` bucket.

The CommHub runtime migration is additive and uses `IF NOT EXISTS` for its new objects. Existing shared databases must still be checked read-only and backed up before applying it. Do not assume the migration has been applied just because the file is present.

## Reference SQL — do not apply

Files in `docs/sql-reference/` are historical, obsolete, optional native-table proposals, or incomplete proposals. They are deliberately outside `supabase/migrations/` so Supabase CLI does not apply them automatically. Poll SQL is not a complete feature: the current source tree contains no poll UI/API and the reference DDL does not contain a finished RLS policy set.

## Tables owned by the pre-existing shared template

The current code references these non-`mux_*` / non-`wg_*` tables, but their DDL is not part of this repository's supplied migration set:

- `settings_versions`
- `feature_flags`
- `user_activity`
- `conversations`
- `conversation_participants`
- `messages`
- `profiles`
- `homepage_sections`
- `audit_logs`

The application appears to rely on an existing shared Supabase template for these objects. Their exact schema, constraints, triggers, policies and seed data must come from that original template migration set. A fresh standalone Supabase project must provision those original migrations before enabling dependent pages/routes. **Do not fabricate these tables or apply guessed DDL to a live shared project.**

## Runtime tables accounted for in the consolidated migration

The source previously referenced `mux_ai_jobs` and `mux_post_reactions` without creating them in the included base migrations. The consolidated runtime migration now creates them with service-role-only access. `mux_notification_prefs` now includes `messages`, which the current API selects and updates; the same migration provisions `mux-banners`, which `/api/upload` expects.

`mux_mentions` and `mux_cta_clicks` are cleanup-only legacy references with no active writer in this source tree. The post-delete cascade now tolerates only a known missing-relation response for those optional legacy tables. Permission, network and other database errors still stop the delete flow. CTA click analytics are currently derived from `audit_logs`, not from `mux_cta_clicks`.

## Read-only schema inspection

Before applying any migration to an existing project, run this read-only query in Supabase SQL Editor. It returns names and column types only; do not export personal rows or credentials:

```sql
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'mux_profiles', 'mux_notification_prefs', 'mux_posts',
    'mux_ai_jobs', 'mux_post_reactions', 'mux_comments',
    'settings_versions', 'feature_flags', 'user_activity',
    'conversations', 'conversation_participants', 'messages',
    'profiles', 'homepage_sections', 'audit_logs',
    'wg_users', 'wg_submissions'
  )
order by table_name;

select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'mux_profiles', 'mux_notification_prefs', 'mux_ai_jobs',
    'mux_post_reactions', 'settings_versions', 'feature_flags',
    'user_activity', 'conversations', 'conversation_participants',
    'messages', 'profiles', 'homepage_sections', 'audit_logs'
  )
order by table_name, ordinal_position;

select id, name, public, file_size_limit
from storage.buckets
where id in (
  'mux-avatars', 'mux-post-images', 'mux-post-videos',
  'mux-post-documents', 'mux-message-attachments', 'mux-banners', 'wg-private'
)
order by id;
```

Compare the result with the route/schema expectations and the migration files. Do not paste credentials or personal records into chat. Share only table/column names and errors with sensitive values redacted.

## Destructive database command guard

`npm run db:push` no longer accepts `--accept-data-loss`. `npm run db:reset` now refuses when `NODE_ENV=production` and requires both `ALLOW_DB_RESET=true` and `CONFIRM_DB_RESET=YES`; use it only against disposable local databases. Production schema changes must be reviewed additive migrations with a backup and rollback plan. Never use `db:reset` or `db:push` against a production/shared database.

## Dependency lockfiles

The V5 archive's root npm lockfile and root/sidecar Bun lockfiles did not match the package manifests/security overrides. They are retained as clearly-labelled snapshots under `docs/lockfile-snapshots/`, not as active lockfiles. This environment could not reach `registry.npmjs.org`, so it was not possible to generate trustworthy replacement lockfiles here. On a network-enabled machine, run `npm install` (or `bun install` if using Bun) once to create a fresh lockfile; the Windows verification script then runs `npm ci` against that newly generated npm lockfile to verify reproducibility. Do not use `npm ci` before the first `npm install`. The current package also declares `@next/env` directly for the Windows/macOS/Linux standalone start wrapper; run `npm install` after receiving this final repair package so the lockfile includes that declaration.

## Security and deployment caveats

- The source includes session cookies, origin/CSRF checks, CSP/security headers, role/status guards, upload sniffing, private-message signed URLs and service-key-only database access. This is static evidence, not a penetration test.
- The upload proxy and upload route reject declared multipart request bodies larger than 102 MiB before calling `formData()`; per-file MIME/category limits still apply afterwards. Chunked requests may omit `Content-Length`, so the reverse proxy/hosting platform must also enforce a request-body ceiling.
- `src/lib/rate-limit.ts` is process-local. It is not a distributed limiter across serverless or horizontally scaled instances. Use a shared atomic rate-limit store for multi-instance production.
- The local `npm run start` command loads `.env.local` via `scripts/start-standalone.mjs`; `.env.local` itself is not distributed. The actual contents of Supabase data, Vercel secrets, payment/video provider credentials and webhooks are not present. Do not upload them to chat. Verify them in the hosting provider's secure environment.
- The build's Prisma dynamic-filesystem tracing warnings need deployment-size verification; they were not suppressed with an unsafe ignore comment.
- The existing ESLint configuration keeps some legacy diagnostics at warning/off levels. A lint pass under this configuration is not a proof that every hook/dependency pattern is ideal.
- No browser automation suite is configured in the supplied project. The responsive matrix in `docs/RESPONSIVE-QA-MATRIX.md` is a manual/automated test plan, not evidence that all viewports have already passed.

## External verification still required

1. Run `scripts/verify-release.ps1` on Windows with Node/npm, Bun, and network access. The script installs dependencies, regenerates a valid npm lockfile, verifies `npm ci`, validates/generates both Prisma clients, runs full and production audits, lint, build and the realtime Bun audit.
2. Confirm the shared-template tables and their expected columns with the read-only SQL above. Check the active migrations against the real database history before applying anything.
3. Run all authentication/authorization/IDOR, CRUD, upload, messaging, realtime, notification, checkout/payment, scheduled-post, Work Guideline submission/payment and admin workflows against a staging database and test provider accounts.
4. Run the full responsive viewport matrix and keyboard/touch checks in real browsers/devices. Resolve clipping, horizontal overflow, safe-area, focus, modal and table-scroll issues without removing features.
5. Only then deploy to staging, monitor logs/health, and promote to production with a backup and rollback plan.

A source ZIP cannot honestly guarantee “100% bug-free”. It can provide a controlled repair baseline and explicit verification gates; the live database, external providers and actual user journeys must pass before the site is called production-ready.
