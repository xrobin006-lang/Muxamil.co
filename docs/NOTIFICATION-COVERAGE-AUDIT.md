# Muxamil.co notification coverage audit

This document records the notification paths present in the source tree and the delivery policy used by the shared Web Push layer.

## Delivery rules

- Persistent in-app notification rows are the source of truth.
- Web Push is a secondary delivery channel and must never make the underlying business action fail.
- Push is reserved for events requiring a response, decision, or direct attention. Normal published posts/videos/statuses and routine engagement stay in the in-app notification center.
- The browser permission prompt is requested only after an explicit button click. Websites cannot grant notification permission silently.
- Existing browser subscriptions are re-upserted to the signed-in Muxamil identity after app startup when permission is already granted.
- Notification click targets are same-origin URLs; the service worker rejects external destinations.

## Main Muxamil platform

| Event | Recipient | In-app path | Device push policy |
|---|---|---|---|
| Admin chat message | Member | `mux_notifications` (`message`) | Push |
| Member chat message | All active admins | `mux_notifications` (`message`) | Push |
| Direct message | Conversation recipient | `mux_notifications` (`dm`) | Push unless the conversation is muted |
| Community post submitted for moderation | Admins | `community_post` | Push |
| Community post approved/rejected | Author | `community_approved` / `community_rejected` | Push |
| Store order created | Admins | `store-order` | Push |
| Store payment proof submitted | Admins | `store-payment` | Push |
| Store payment approved/rejected | Customer | `store-payment-approved` / `store-payment-rejected` | Push |
| Store order status changed | Customer | `store-order` | Push |
| User report / store report | Admins | `report` / `store-report` | Push |
| Account verified/unverified, blocked/unblocked, messaging restriction, security event | Affected member | Existing account notification types | Push |
| Admin-to-member / member-to-admin support response | Other participant | Message notification | Push |
| New registration welcome | New member | `welcome` | In-app only; no admin approval is required by the current registration flow |
| New post published, like, follow, mention and routine engagement | Relevant member | Existing in-app types | No device push |

## Work Hub / Work Guideline

| Event | Recipient | In-app path | Device push policy |
|---|---|---|---|
| New card/Gmail submission before payout details are completed | Admins | Work Hub `ADMIN_NEW_SUBMISSION` | Push alert that a new submission arrived; a separate ready-for-review alert follows after payout details are completed |
| Submission received / payout details saved | Member | `SUBMISSION_RECEIVED` / `PAYMENT_DETAILS_SAVED` | Push acknowledgement so the member knows the request and payout details were received |
| Payout details completed; submission moves to admin verification queue | Admins | `ADMIN_PAYMENT_DETAILS` | Push |
| New Work Hub support/contact message | Admins | `CONTACT` | Push |
| Verification deadline exceeded | Admins | `OVERDUE` | Push |
| Submission under review / approved / rejected / action required / payment processing | Member | Work Hub `Notification` records | Push |
| Gmail entry review and eligible amount adjustment | Member | Work Hub `Notification` records | Push |
| Payment processing / partial / completed / failed / reversed / receipt available | Member | Work Hub `Notification` records | Push |
| Admin support reply / member note / account restriction update | Member | Work Hub `Notification` records | Push |

## Onboarding and device lifecycle

- A compact activation prompt is rendered for authenticated users in the main app and Work Hub, outside the Notifications page. Dismissal is scoped per signed-in account so one person sharing a browser does not hide onboarding for another account.
- Only the explicit **Enable important alerts** button invokes `Notification.requestPermission()`.
- If permission is already granted, the app checks the existing browser subscription and re-registers it with `/api/push/subscribe` for the current authenticated account.
- If permission is denied, the site cannot reopen the browser prompt or change the browser setting. In-app notifications remain available; the prompt is not repeatedly shown.
- Multiple device endpoints are supported per user. A single browser endpoint can also be associated with more than one signed-in account without one account overwriting the other. Stale 404/410 endpoints are deleted after send attempts.

## Known infrastructure requirements / limitations

- Production must have `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a valid `VAPID_SUBJECT` (for example `mailto:...`) configured in the deployment environment.
- Every device/browser profile must grant browser notification permission once. A web page cannot silently enable it.
- Sound, vibration, background delivery, and delivery while a browser is fully closed remain subject to the platform, browser, OS notification settings, battery policies, and network availability.
- Email fallback is not configured by this source alone; it requires a real mail provider and verified sender configuration. In-app notifications remain the durable fallback already present.
- This audit is source-based. End-to-end delivery to physical devices and a production build still require testing in the user's configured environment.


## Account-scoped device subscription repair

Older releases stored a single userId per push endpoint. When an admin and member signed into the same browser profile, the later login overwrote the earlier account's mapping. The current storage key scopes each row by a hash of both endpoint and account id, migrates a legacy row only when it belongs to the same account, and removes only the current account's row on unsubscribe. If another account still uses the same browser endpoint, the browser-level subscription is retained for that account. Work Hub notification delivery also repairs a legacy `wg_users` to `mux_profiles` identity link by the normalized account email when needed. A self-only `/api/push/test` endpoint and a Send test alert control expose provider acceptance per account; HTTP 200 from subscription registration alone is not treated as proof of delivery. The returned `accepted` count means the browser push service accepted the request, not a guarantee that the OS displayed it.
