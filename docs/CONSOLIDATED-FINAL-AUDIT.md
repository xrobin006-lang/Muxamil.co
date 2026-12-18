# Muxamil.co — consolidated source repair and release audit

**Snapshot:** 15 December 2026  
**Input:** `Muxamil.co-Source-Repair-Candidate-v5.zip`  
**Disposition:** Consolidated repair candidate — **not yet certified for production**.

## Executive verdict

The source tree has been consolidated into one package and several concrete source, database-migration, upload-boundary, packaging and documentation issues have been addressed. The work preserves the current feature surface; it does not delete application routes or turn off additional product features.

It would be misleading to call this ZIP “100% error-free” or “production-ready”: the package registry was unreachable in the audit environment, so a fresh dependency install and lockfile generation could not complete. Without installed dependencies, a full TypeScript type-check, ESLint run and Next.js build cannot be performed here. The live Supabase project, provider credentials, sidecar host and real browser/device sessions are also unavailable. The remaining release gates are listed below and in `scripts/verify-release.ps1`.

## Source inventory

- Next.js App Router API handlers: 174.
- TSX UI components: 224.
- TypeScript / TSX files under `src/`, `mini-services/` and `scripts/`: 488.
- Prisma schemas: 2. The root schema is legacy SQLite tooling; Work Guideline uses PostgreSQL.
- Active Supabase migrations: 3.
- Historical / reference SQL files retained outside the active migration directory: 4.

## Repairs included in this consolidated candidate

### 1. Database and SQL readiness

The active migrations now provide the current CommHub runtime objects that the source code directly expects but that were absent from the supplied base migration:

- `mux_profiles.banner_url` for profile-banner persistence.
- `mux_notification_prefs` and its `new_posts`, `reactions`, `replies`, `mentions`, `messages` and `updated_at` fields.
- `mux_post_reactions` with the current six reaction tokens, service-role-only access and a guarded uniqueness-index creation (existing duplicate rows are not deleted).
- `mux_ai_jobs` for AI engagement deduplication/audit records.
- The public `mux-banners` Storage bucket with the current 8 MiB object limit.

The active CommHub runtime migration is additive and idempotent for the objects it owns. It assumes the base migration has already run. No SQL was executed against a live database during this repair.

The Work Guideline PostgreSQL migration remains a separate optional migration for installations that enable Work Guideline. The four historical/reference SQL proposals have been moved out of `supabase/migrations/` into `docs/sql-reference/` so they are not accidentally applied as routine migrations. Polls are not implemented by the current source UI/API and their historical SQL proposal is not treated as a completed feature.

### 2. Legacy cascade behavior

The post hard-delete cascade previously referenced `mux_mentions` and `mux_cta_clicks`, although neither table has an active writer or base-schema definition in this source snapshot. The cascade now tolerates only known missing-relation responses for those optional legacy cleanup tables. Permission errors, network errors and other database failures still stop the operation. Existing legacy rows are still cleaned up when the tables exist.

### 3. Upload request boundary

The request proxy and `/api/upload` route now reject declared multipart request bodies larger than 102 MiB before the route calls `formData()`. Existing per-category file-size, MIME allowlist, filename and magic-byte validation remains in place. Because chunked requests may omit `Content-Length`, the reverse proxy/hosting platform must also enforce a request-body ceiling; this limitation is documented.

### 4. Dependency and lockfile safety

The root manifest and realtime sidecar manifest contain compatible security-resolution constraints for the audited dependency families, including `cross-spawn`, `deepmerge-ts`, `effect`, `ws`, `engine.io`, `engine.io-client` and `socket.io-adapter`. Prisma CLI and Prisma Client retain matching major/minor manifest ranges; the previous npm dry-run proposal to downgrade Prisma CLI alone to 6.12 while leaving Client at 6.19 was not applied.

The V5 lockfiles did not match the manifests/overrides. Their original bytes are preserved under `docs/lockfile-snapshots/` as evidence, but they are deliberately **not active lockfiles**. No lockfile integrity hashes were fabricated. On a network-enabled machine, run `npm install` once to generate the root `package-lock.json`, then `npm ci` to verify reproducibility. Run `bun install` in the root (if using Bun) and in `mini-services/realtime-service` to create fresh Bun lockfiles.

### 5. Destructive database-command guard

`db:push` no longer passes `--accept-data-loss`. `db:reset` uses a guard that refuses to run in production and requires both `ALLOW_DB_RESET=true` and `CONFIRM_DB_RESET=YES`. Production schema changes must use reviewed additive SQL migrations, backups and a rollback plan.

### 6. Cross-device baseline and QA coverage

The app already included a device-width viewport declaration, mobile navigation branches, safe-area padding and responsive Tailwind breakpoints. The consolidated source retains these and adds a small viewport normalization baseline using dynamic viewport units, touch-friendly horizontal overflow behavior and text-size normalization. The responsive matrix now covers 320–430 px phones, tablets, laptops and 1920 px desktop, and enumerates the member, admin, store, messaging and Work Guideline screens.

This is a source-level improvement and test plan, **not evidence that all pages have passed real browser tests**. A static inventory found the largest public asset is under 1 MiB; this does not measure route bundle size, image delivery, database latency, Core Web Vitals or runtime memory. Visual overflow, keyboard avoidance, sticky elements, focus states, dialogs, tables and touch targets still require the included matrix to be run in actual browsers/devices.

### 7. Operational documentation and backup script

The README now discloses the pre-existing shared-template table dependency. Historical patch/overlay instructions and earlier repair notes are archived under `docs/history/` to avoid being mistaken for current installation instructions. The backup script now includes only paths that exist, so intentionally absent generated lockfiles do not create a partial tarball that is reported as successful.

## Database prerequisites not defined by the supplied migrations

The current application also relies on the following shared-template Supabase tables, whose authoritative DDL/constraints/RLS/seed data were not included in the uploaded repository:

- `settings_versions`
- `feature_flags`
- `user_activity`
- `conversations`
- `conversation_participants`
- `messages`
- `profiles`
- `homepage_sections`
- `audit_logs`

These tables are used by feature storage/status/Learning Hub/PWA, DM conversations and messages, feature switches, store/explore configuration, user reports/activity and audit flows. Some code has fallbacks when a table is unavailable, but other feature operations will fail or become unavailable if the required table/columns are absent. Restore these objects from the original shared-template migration set. **Do not create guessed substitute tables or run guessed DDL against an existing shared/production database.**

The code also attempts to call a `generate_referral_code` RPC when provisioning the shared profile and has a secure random fallback if that RPC is unavailable. That RPC is therefore optional for registration but may be required if the original referral-code behavior is expected.

Before applying any migration to an existing project, take a backup and run the read-only inspection queries in `docs/RELEASE-READINESS.md`. Confirm the real schema/history before applying the three active migrations.

## Additional limitations that affect production readiness

- **Rate limiting:** `src/lib/rate-limit.ts` uses a per-process in-memory map. It is not shared across multiple serverless or horizontally scaled instances. A multi-instance deployment needs a shared atomic limiter (for example, Redis or a database-backed RPC) and a separate staging test.
- **Realtime deployment:** the Socket.IO sidecar must be kept running and correctly reverse-proxied. Static source inspection cannot verify ports, process supervision, origins, secrets or reconnect behavior in the deployed host.
- **Member comments:** the current member comments API explicitly responds that comments are disabled. Admin legacy comment moderation and AI-authored rows are separate code paths. This package does not silently re-enable or remove that product decision.
- **Polls:** no end-to-end poll UI/API is present in the current source. A table-only SQL proposal would not constitute a working poll feature and is retained as reference only.
- **External services:** actual Supabase, payment/video provider credentials, webhooks, cron delivery and email/push providers were not included or exercised.
- **Build tracing:** previous local Next.js output reported two generated Prisma dynamic-filesystem tracing warnings. The final deployment bundle size still needs to be inspected on the target host.
- **Lint policy:** the source's existing ESLint configuration has legacy rules set to `off` and `react-hooks/set-state-in-effect` is a warning while effect patterns are refactored. A zero-error lint result under that policy would not prove that all React effects are architecturally ideal. The current consolidated candidate has not had ESLint run here.

## Validation performed in this packaging environment

| Check | Result | Meaning |
|---|---|---|
| ZIP input CRC | Passed | Uploaded V5 archive was readable before edits. |
| TypeScript/TSX syntax parse | 491 files, 0 parse diagnostics | Parser/syntax only; not a project type-check. |
| JSON parse | 8 files, 0 errors | Manifest/config syntax is valid. |
| Shell script syntax | Passed | `bash -n` passed for `scripts/*.sh`. |
| Node script syntax | Passed | `node --check` passed for `scripts/*.mjs`. |
| npm registry / lockfile generation | Not available | Registry DNS/cache unavailable (`ENOTCACHED` in offline attempt); no active lockfile is claimed. |
| Full type-check / ESLint / Next build | Not run | Required dependencies are not installed in this environment. |
| Prisma validate/generate | Not run | Requires installed Prisma CLI and real Work Guideline DB env configuration for full runtime checks. |
| SQL execution | Not run | No live/staging DB connection; migrations are provided for review only. |
| Browser/device regression | Not run | No browser automation suite or connected physical devices in this environment. |

A previous local V4 run supplied in the conversation had a successful Next.js build and 120/120 generated static pages, but that is not a verification result for this consolidated source candidate.

## Required final release gates on Windows

From the extracted project root, with Node/npm, Bun, network access and the local `.env` configured (do not send secrets in chat):

```powershell
.\scripts\verify-release.ps1
```

The script generates a fresh npm lockfile, verifies a clean `npm ci`, validates both Prisma schemas, runs full and production npm audits, ESLint, the Next.js production build, and the realtime sidecar Bun audits. A failed gate means do not deploy; resolve the exact failure and re-run the entire script.

Then, against a **staging** Supabase project:

1. Check migration history and the shared-template tables/columns using the read-only SQL in `docs/RELEASE-READINESS.md`.
2. Back up the database and Storage objects.
3. Review/apply the active migrations in timestamp order, only where their objects are missing and the migration history is appropriate.
4. Exercise registration/login, session invalidation, role separation, admin authorization/IDOR, member feed, profiles, follows, notifications, chat/DM attachments, uploads, store/order/payment callbacks, scheduled publishing, AI flows, Work Guideline submissions/payments/tutorials and admin workflows.
5. Run `docs/RESPONSIVE-QA-MATRIX.md` at the listed viewport sizes on current Chrome, Firefox, Safari/iOS Safari and Android Chrome; fix actual clipping/overflow/keyboard/focus issues without removing features.
6. Review logs, health checks, sidecar reconnect behavior, deployment tracing size, backup and rollback plan before production promotion.

## Final statement

This is one consolidated source-repair candidate, not another intermediate patch overlay. It improves documented source/migration/packaging issues and contains one reproducible verification path. It cannot honestly be represented as “100% error-free” until the external lockfile generation, build/lint/type-check, live database, provider and cross-device regression gates above have actually passed. No live data was changed and no production credentials were added to the ZIP.
