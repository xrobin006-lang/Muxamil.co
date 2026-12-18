# Muxamil.co — consolidated source manifest

**Snapshot date:** 16 December 2026  
**Status:** Final consolidated corrective candidate; not a production certification.

This manifest supersedes earlier package manifests and delivery notes. The current source is a Next.js 16 / React 19 / TypeScript application with Supabase as its primary data store, a Bun Socket.IO realtime sidecar, and a separate Work Guideline Prisma schema.

## Current inventory

- Files in this package (excluding this manifest): 589
- TypeScript / TSX files in `src/`, `mini-services/` and `scripts/`: 488
- App Router API route handlers: 174
- TSX UI components: 224
- Prisma schemas: 2 (`prisma/schema.prisma` is legacy SQLite tooling; `prisma/work-guideline.prisma` is PostgreSQL Work Guideline).
- Active Supabase migration files: 3.
- Historical / reference SQL files retained outside active migrations: 4.

## Authoritative documentation

- `README.md` — current feature and setup overview.
- `docs/RELEASE-READINESS.md` — active SQL migrations, external shared-template dependencies, lockfile bootstrap, security caveats and release gates.
- `docs/LOCKFILE-BOOTSTRAP.md` — why stale lockfiles are archived and how fresh active lockfiles are generated.
- `docs/RESPONSIVE-QA-MATRIX.md` — required phone, tablet, laptop and desktop viewport checks.
- `docs/CONSOLIDATED-FINAL-AUDIT.md` — original consolidated repairs and first audit snapshot.
- `docs/FINAL-REPAIR-AND-RELEASE-REPORT.md` — 16 December corrective fixes, current test boundaries and final release gates.
- `scripts/verify-release.ps1` — Windows dependency, Prisma, audit, lint and build verification.
- `scripts/start-standalone.mjs` — loads local Next.js environment files before the standalone server starts.

## Packaging notes

- Previous V5 lockfiles are retained under `docs/lockfile-snapshots/` for traceability only; they are not active lockfiles. Generate fresh active lockfiles via `npm install` / `bun install` as documented.
- Real `.env`, `.env.local`, realtime `.env`, live database contents and provider credentials are deliberately excluded.
- `node_modules/`, `.next/`, caches and generated Prisma clients are excluded and are regenerated locally.
- Historical patch overlays and earlier repair notes are archived in `docs/history/`; do not apply them over the consolidated tree.

## Verification boundary

The 16 December corrective pass includes syntax checks for the changed TS/TSX files, Node syntax checks for the new standalone start helper, package JSON validation, shell syntax checks, and a ZIP integrity/content gate. A clean dependency install, full project type-check, ESLint, Next.js build, live Supabase schema, provider integrations, realtime behavior and responsive browser journeys still require validation on the target environment. No claim of “100% error-free” or production certification is made by this source archive alone.
