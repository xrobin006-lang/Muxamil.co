# Muxamil.co — Source Audit & Repair Status

Date: 2026-12-14

This is a source-level repair candidate based on the uploaded ZIP. It is not a claim that the live deployment or database has been tested.

## Changes applied

1. **Work Guideline role separation** — `src/lib/wg/auth.ts`
   - Existing `wg_users.role` is no longer overwritten on every sign-in/request from the global `mux_profiles.role`.
   - Email-linking of an existing/imported Work Guideline row also preserves its local role.
   - A newly created Work Guideline row still initializes from the current Muxamil admin role once, matching `docs/WORK-GUIDELINE-INTEGRATION.md`. The existing `scripts/bootstrap-work-guideline-admin.ts` remains the explicit admin restoration path for imported rows.

2. **Realtime authorization refresh** — `mini-services/realtime-service/index.ts`
   - The authenticated socket stores the session issue time (`iat`).
   - Every 60 seconds, the service refreshes the authoritative profile, checks blocked status and password-change time, and updates admin-room membership if the Work Guideline-independent Muxamil admin role changes.
   - Strict revalidation fails closed: if the profile cannot be verified, the socket is disconnected. Multiple concurrent refreshes for the same user are coalesced.
   - Availability trade-off: during a Supabase profile lookup outage, active sockets may be disconnected and will need to reconnect after service is restored.

3. **Learning Hub notifications** — `src/app/api/cron/publish-tutorials/route.ts`
   - Member selection now filters `mux_profiles.status = 'active'`, matching the supplied SQL schema; it no longer queries a non-existent `mux_profiles.is_active` column.

4. **Hosted video deletion** — `src/lib/video-hosting.ts`
   - Provider network failures and non-success HTTP responses are no longer swallowed.
   - Missing videos (404) are treated as idempotent success; Cloudflare's response must also confirm success.
   - Provider configuration errors are surfaced rather than returning a false success; the admin API returns a 502 on provider failure.

5. **Upload content-type validation** — `src/app/api/upload/route.ts`
   - For file types covered by magic-byte detection, a detectable content/MIME mismatch is rejected even when both MIME types are otherwise allowed; compatible ISO-BMFF declarations (MP4, QuickTime, M4A) remain supported because they share the generic `ftyp` signature.

6. **Work Guideline environment configuration**
   - `.env.example` now lists `WORK_GUIDELINE_DATABASE_URL` and `WORK_GUIDELINE_DIRECT_URL` with their intended use.
   - `docs/ENVIRONMENT.md` now documents these settings.

7. **Dependency security constraint**
   - Root and realtime-service package manifests now require `engine.io@6.6.13` through package-manager overrides/resolutions.
   - The supplied root `package-lock.json` still pins `engine.io@6.6.11`, and `mini-services/realtime-service/bun.lock` still pins `engine.io@6.6.9`. The environment could not reach the package registry to regenerate these lockfiles. **Do not use frozen/CI installs from this candidate until the lockfiles have been regenerated.**
   - Required commands on an internet-connected development machine:
     1. From project root: `npm install`
     2. From `mini-services/realtime-service`: `bun install`
     3. Verify both lockfiles now resolve `engine.io` to `6.6.13` or newer.

## Validation performed here

- Uploaded ZIP passed archive integrity test before edits.
- Changed TypeScript files passed TypeScript transpilation/syntax checks.
- Changed `package.json` files passed JSON parsing.
- Relevant source/schema comparisons were checked for the findings above.

## Validation not completed

- Full dependency installation, Next.js production build, ESLint, runtime API tests, database integration tests, realtime integration tests, and end-to-end browser journeys were **not** run because `node_modules` was not included and the package registry request timed out in this environment.
- The actual Supabase database, Vercel environment variables, provider credentials, and deployed service configuration are not present in the ZIP; their live state cannot be verified from source files alone.
- No SQL migration, database reset, schema push, or live-data mutation was performed.

## Safe next validation sequence

After regenerating the lockfiles as above and setting the real environment variables locally (never commit them):

```bash
npm run lint
npm run build
npm audit
```

Then start the realtime service from `mini-services/realtime-service` and run the documented smoke tests for sign-in, Work Guideline admin/member roles, blocking/password rotation, messaging/presence, tutorial publish notifications, uploads, and hosted-video deletion. Review the resulting SQL migration state in Supabase before enabling affected features. Do not run `db:push --accept-data-loss` or `db:reset` against production.

## Security advisory reference

Engine.IO 6.6.13 was released on 2026-11-23 and includes bounded polling request-body buffering and timeout handling. See the [official Engine.IO changelog](https://github.com/socketio/socket.io/blob/main/packages/engine.io/CHANGELOG.md) and [npm package release](https://www.npmjs.com/package/engine.io).

## Follow-up after local verification (2026-12-14)

The user ran the supplied candidate locally and reported:
- `next build` completed successfully on Next.js 16.4.6.
- TypeScript completed successfully.
- 120/120 static pages were generated.
- `bun install` completed successfully in `mini-services/realtime-service` (24 packages installed).
- `npm run lint` failed. The command summary reports 2,108 problems (614 errors, 1,494 warnings). The visible diagnostics include generated Prisma runtime/compiler output and two `react-hooks/set-state-in-effect` errors in the two `use-mobile.ts` hooks.

Follow-up source changes in this candidate:
- ESLint now excludes `src/generated/**` and other generated directories instead of linting generated Prisma output.
- Both mobile hooks use `React.useSyncExternalStore` rather than synchronously setting state inside an effect.
- Root `package.json` Engine.IO override is raised to `^6.6.13`.

Important: lockfiles still need to be regenerated on a network-enabled machine using `npm install` at the project root and `bun install` in `mini-services/realtime-service`. The checked-in root `package-lock.json` and realtime `bun.lock` in this archive had older Engine.IO resolutions when packaged. Verify `npm ls engine.io` and inspect the Bun dependency tree after installation; both should resolve Engine.IO to 6.6.13 or later. Do not deploy until this is verified.

The user's build log also reports two Turbopack file-tracing warnings from generated Work Guideline Prisma runtime files. Build passes, but deployment bundle tracing should be reviewed separately.
