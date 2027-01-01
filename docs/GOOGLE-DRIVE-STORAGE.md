# Google Drive storage pool for Muxamil.co

This feature adds Google Drive as an optional destination for new public media. It does not replace Supabase as the application database or rewrite existing media URLs.

## Google Cloud setup

1. Open a Google Cloud project you control and enable **Google Drive API**.
2. Configure the OAuth consent screen. Add the admin Google accounts as test users while the app is in Testing mode.
3. Create an OAuth Client ID with application type **Web application**.
4. Add this exact Authorized redirect URI:

   `https://muxamil-co.vercel.app/api/admin/storage/google/callback`

5. Add these values to Vercel Project Settings → Environment Variables → **Production**. Do not put the client secret in GitHub or browser code.

   - `GOOGLE_DRIVE_CLIENT_ID`
   - `GOOGLE_DRIVE_CLIENT_SECRET`
   - `GOOGLE_DRIVE_REDIRECT_URI=https://muxamil-co.vercel.app/api/admin/storage/google/callback`

6. Redeploy Production after saving the variables. Open Admin → Platform Settings → Storage and connect each Google account.

The application requests `openid`, `email`, `profile`, and the narrow `drive.file` scope. It creates and manages only Muxamil-created files in its own `Muxamil.co Media` folder, not the user's entire Drive.

## Storage behaviour

- Posts, product details, text, users, orders, settings and relational records stay in Supabase.
- New public images, videos, audio, PDFs, profile images, banners and Learning Hub media may use a connected Drive account.
- Private message attachments remain in the existing private Supabase bucket.
- Drive uploads use resumable sessions. Media is served through a signed Muxamil URL; Drive files are not made public.
- The uploader checks Google account quota, keeps a safety reserve, selects a suitable account, tries another account after failure, and falls back to the existing Supabase bucket.
- Pausing an account stops new uploads there; the account and existing media references remain connected.
- Existing files are not moved, copied or deleted when this feature is enabled.

## Quota and reliability notes

A personal Google account's free storage is shared across Google Drive, Gmail and Google Photos. It is not a separate 15 GB Drive-only allowance. The quota can change when an account is used elsewhere.

Google Drive is an optional media provider, not a database replacement or an infinite-storage guarantee. If every connected Drive and the existing Supabase bucket rejects an upload, that upload fails safely rather than saving a broken media reference. Existing website records and previously uploaded media remain at their current locations.

OAuth refresh tokens are encrypted using AES-256-GCM with a key derived from the server-only `SESSION_SECRET`. If that secret is rotated, reconnect the Google accounts to re-encrypt their tokens. Revoking Muxamil's access from Google also stops Muxamil from reading those Drive files until the account is connected again.

For long-term access, publish the OAuth consent app in the appropriate state and complete any Google verification required for your app. Google may expire refresh tokens while an external OAuth project remains in Testing mode.
