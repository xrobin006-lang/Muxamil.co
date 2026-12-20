# Work Hub stability and important device alerts

## What changed in this source repair

- Work Hub session checks no longer convert a database/network failure into a false signed-out state. A true missing session still returns the sign-in flow; a temporary service failure stays on the page and exposes a retry state.
- Work Hub provisions linked local accounts without writing the same profile fields on every request and handles simultaneous first-login creation races.
- The Work Hub Prisma client is cached per serverless runtime. Supabase Transaction Pooler URLs receive PgBouncer mode and conservative connection/pool timeouts when those parameters are not already present.
- Work Hub API responses distinguish missing database configuration, missing migration/schema, transient database connection errors and unexpected server errors. The browser retries temporary session checks without clearing the account.
- Notification persistence and push are best-effort side effects; a notification provider outage must not turn an already-saved submission or decision into a failed request.
- A read-only Work Hub database health probe is available at `GET /api/work-guideline/health`.
- Device push is sent only for pending reviews, support messages, overdue items, payment decisions and direct messages / admin responses. Routine new posts, published statuses, tutorials and videos remain in-app only.
- Push tap targets are same-origin and open the admin/member queue or detail page. The Work Hub has a support-message inbox with handled/open tracking. For signed-in members, admins can reply in Work Hub and the member receives an in-app notification plus device push when enabled; anonymous contact messages retain the email-reply action.

## Required production configuration

Set these in the same Vercel project/environment that serves the live Muxamil site:

1. `WORK_GUIDELINE_DATABASE_URL`: Supabase **Transaction Pooler** URL from the same database project as Muxamil. The runtime adds `pgbouncer=true` and a small connection limit if missing.
2. `WORK_GUIDELINE_DIRECT_URL`: the same project's Direct URL, or Session Pooler URL if Direct networking is not available. This is for Prisma tooling/migrations, not per-request runtime traffic.
3. `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: generate a matching key pair locally with `npx web-push generate-vapid-keys`. Keep the private key secret and configure all three values on the hosting platform. Never commit real credentials.

Keep the existing `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET` and other Muxamil production values unchanged. Changing server environment variables requires a new deployment/restart before the running functions use them.

## Database checks

- Confirm `supabase/migrations/2026-11-21-work-guideline-integration.sql` has already been applied to the **existing Muxamil Supabase project**. Do not apply migrations blindly to production: inspect schema first and back up the project.
- Also review the other release prerequisites in `docs/RELEASE-READINESS.md`, including the 2026-12-15 CommHub runtime migration and the shared-template tables listed there.
- Open `https://YOUR-DOMAIN/api/work-guideline/health`. A healthy result reports `ok: true` and `database: "connected"`; HTTP 503 means the app cannot currently query the Work Hub database. The response never includes connection strings or personal data.

## Enable alerts on devices

- Sign in to Muxamil on the administrator's phone and open Work Hub → Notifications.
- Tap **Enable on this device** and allow the browser's notification permission. Repeat on every administrator device that should receive alerts; each device has its own browser subscription.
- Members can enable alerts from their own Notifications page to receive their approval/rejection/payment decisions and replies.
- Push delivery requires HTTPS and a browser with Web Push support. Android vibration is requested by the service worker, but the operating system/browser controls whether sound or vibration is actually played (for example, silent mode, DND and per-site notification settings can override it).

## Critical notification policy

Admin device alerts: submitted payout details moving a record into verification, new support messages, overdue work, and replies to signed-in members' support questions. Initial card/Gmail records remain visible in the in-app admin inbox, but do not phone-alert until the member completes the payout-details step and the record is genuinely waiting for admin verification. Member device alerts: under-review/approved/rejected/action-required changes, Gmail-entry decisions, member-visible admin notes and payment/receipt outcomes. Main Muxamil alerts include direct messages/chat responses, community posts awaiting admin approval, store orders/payments and reports. Routine publishing/engagement notifications do not trigger device push.

## Live acceptance checks

1. On production, check `/api/work-guideline/health` several times over a short interval and after a cold deployment.
2. Enable push on one administrator phone and one member device.
3. Submit one test card/Gmail entry; confirm it appears in the in-app admin inbox but does not send a premature phone alert while payout details are still missing.
4. Submit payout details; confirm the admin receives a phone alert that opens that exact submission.
5. Approve and reject test submissions separately; confirm only the relevant member receives the correct alert and it opens the relevant submission.
6. Record a test payment decision; confirm the member's outcome alert opens payment/submission history.
7. Send an admin/member chat message and verify the recipient gets a push deep link into the inbox/thread. Reply to a signed-in Work Hub support message and verify the response appears in that member's Notifications with a device alert when enabled.
8. Publish a normal post/status/video; confirm it does **not** send a device push.
9. Check admin and member pages at mobile and desktop widths, plus browser logs and Vercel function logs.

The archive cannot verify the live Supabase schema, Vercel environment variables, provider credentials, actual phone notification permissions, or production delivery. Those live acceptance checks are required before treating the deployment as verified.
