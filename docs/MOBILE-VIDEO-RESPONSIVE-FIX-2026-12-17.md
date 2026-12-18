# Mobile video responsive sizing fix — 2026-12-17

## Reported issue

The desktop video player looked normal, but in a mobile-width viewport the
YouTube player on the Learning Hub / Watch Guide page rendered only as a small
video area in the top-left corner of a much larger black player surface. The
remaining player surface appeared empty. The supplied recording reproduced
this specifically on the Watch Guide page after the user selected a video.

## Root cause addressed

The Learning Hub uses `HybridPlayer` and the official YouTube IFrame Player
API. After measuring the responsive player shell, the component called the
API's `setSize()` method and then overwrote the generated iframe's width and
height with percentage values. Percentage heights can resolve against an
ancestor whose height is not definite in a responsive layout; the embedded
player can then retain a small/default internal viewport while the outer
container remains large.

The YouTube IFrame Player API also documents a minimum embedded viewport of
200 × 200 px. The player shell retains its 200 px minimum height and the
measured player dimensions are applied using the API's pixel-based sizing.
See the official documentation:

- https://developers.google.com/youtube/iframe_api_reference
- https://developers.google.com/youtube/player_parameters

## Changes

- `src/components/app/components/hybrid-player.tsx`
  - Uses `YT.Player.setSize(width, height)` with measured responsive viewport
    dimensions and keeps the resulting iframe at those exact pixel dimensions.
  - Positions the API-generated iframe at the top-left of a clipped, full-size
    viewport wrapper.
  - Adds `isolate` / `min-w-0` layout safeguards to the player shell and makes
    the API target fill the viewport.
  - Keeps the 200 px minimum viewport behavior required by YouTube, plus the
    existing ResizeObserver, controls, retries, resume and progress logic.
- `src/components/app/components/social-video-embed.tsx`
- `src/components/app/components/youtube-player.tsx`
- `src/components/app/components/status-viewer.tsx`
- `src/components/app/views/project-view.tsx`
- `src/components/work-guideline/admin/videos.tsx`
  - Each iframe is anchored absolutely inside its own positioned ratio wrapper
    instead of relying on percentage height in an auto-sized box.
- `src/components/app/components/media-renderer.tsx`
- `src/components/app/components/status-publisher.tsx`
- `src/components/app/components/chat/media-message.tsx`
  - Native video elements are explicitly block-level and constrained to their
    available width while preserving their source aspect ratio.

## Verification

- Source archive integrity checked before editing; no `.env.local`, database,
  private key or certificate files were present in the uploaded ZIP.
- TypeScript/TSX syntax transpilation was run for every modified component.
- Targeted static assertions checked the responsive iframe positioning,
  pixel-based YouTube sizing, 16:9 wrappers and bounded native video styles.
- A complete Next.js production build was not run in this environment because
  the source ZIP intentionally excludes `node_modules` and runtime environment
  variables. Physical Android/iPhone playback also cannot be certified from a
  static source check. Test the patched package locally at mobile viewport
  widths before deploying it to production.

## Deployment safety

This is a source-only repair. It does not change database schemas, environment
variables, authentication, uploaded media, video URLs or production deployment.
Do not replace the deployed site until the local responsive playback checks and
normal project regression checks pass.
