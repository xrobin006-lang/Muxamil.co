MUXAMIL.CO — FEATURES UPDATE (2026-12-03)
========================================

This update adds:
- Today / Yesterday / 2 Days Ago / Choose Date / All Posts filters in Home and Explore.
- Website Features Tutorials, managed from Admin > Website Tutorials & Status.
- Admin status announcements with active/inactive state and optional expiry.
- Add to Home Screen / PWA install prompt and manual browser instructions.
- Embedded YouTube, Facebook and Vimeo links in official post cards. Existing post Link URL is reused. For a custom video cover (especially Facebook/Vimeo), attach an image to the post; the first image attachment becomes the video thumbnail.

IMPORTANT DATABASE STEP
-----------------------
Two new Supabase tables are required. No existing tables are altered.

1. Open the Supabase project used by the live Muxamil.co deployment.
2. Open SQL Editor > New query.
3. Copy the complete contents of:
   supabase/migrations/20261203_feature_tutorials_status.sql
4. Run the SQL once.
5. Deploy the updated application ZIP/source.

The new tables are:
- public.mux_feature_tutorials
- public.mux_status_updates

The server-side Supabase service-role client is used by the API routes. RLS is enabled on both tables; do not expose the service-role key in browser code.

DEPLOYMENT NOTES
----------------
- Do not run `prisma db push`, `prisma db reset`, or any destructive migration for this update.
- Existing authentication, wallet, investments, referrals, Work Guidelines and store logic were not intentionally changed.
- PWA manifest and existing service worker are reused. The service worker is intentionally not changed to avoid caching dynamic app data.
- For Facebook/Vimeo videos where automatic thumbnails are unavailable, attach a suitable image to the post as the cover image.
- Video embedding depends on each provider allowing iframe embedding. Some restricted/private videos may not play.

VALIDATION LIMITATION
---------------------
Source syntax was parsed for all changed TypeScript/TSX files. A full Next.js production build could not be run in this environment because dependency installation did not complete before the execution timeout. Run `npm ci` followed by `npm run build` in the deployment environment before publishing.
