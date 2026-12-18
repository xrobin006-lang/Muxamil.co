# Release verification fixes — 16 December 2026

This note records two defects identified by the Windows release run and corrected in this source package.

## Corrected

1. `src/components/app/views/category-view.tsx`: the category icon style now receives only a non-empty string colour. The source DTO allows `category.color` to be `null`, but React's `CSSProperties.color` does not. The category gradient and icon appearance remain conditional on a valid category colour.
2. `scripts/start-standalone.mjs`: `@next/env` is CommonJS. The launcher now loads `loadEnvConfig` with `createRequire()` rather than relying on a synthetic ESM named export. This allows `npm run start` to load the same Next.js environment files before importing the standalone server.

## Latest user-run checks before these two fixes

- Full npm audit: PASS, 0 vulnerabilities.
- Production npm audit: PASS, 0 vulnerabilities.
- ESLint: PASS, 0 errors and 121 warnings. The warnings are recorded, not hidden or blanket-suppressed.
- Bun audit: PASS, 0 vulnerabilities across 22 packages.
- Bun production audit: PASS, 0 vulnerabilities across 22 packages.
- Production build: FAIL due to the nullable category icon colour TypeScript error; corrected in this package.
- Standalone start: FAIL due to ESM named-import/CommonJS interop for `@next/env`; corrected in this package.

## Verification boundary

The corrections are source-level and the standalone launcher receives a Node syntax check in the packaging workflow. A full production build, dependency audit, live Supabase/RLS check, payment/webhook check, and browser/device regression run must be repeated in the user's Windows environment using the supplied `.env.local` and staging services. No live database migration is run by this package.
