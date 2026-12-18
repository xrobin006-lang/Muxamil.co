# Mobile-first YouTube playback repair

## What changed

- Preloads the official YouTube IFrame Player API while a YouTube tutorial page is visible.
- Avoids an unnecessary asynchronous wait when the API is already ready, allowing player construction to happen in the user's Play click task.
- Requests playback with YouTube's documented `autoplay=1` player parameter while retaining visible native controls and `playsinline=1` for mobile.
- Handles the IFrame API `onAutoplayBlocked` event and presents a direct user-gesture `Tap to play` action when the browser refuses autoplay.
- Delegates autoplay permission to the iframe and removes the undocumented top-level `host` override.
- Preserves saved position, playback speed, progress heartbeats, completion tracking, resize observation, timeout handling, and retries.

## Browser limitation

Autoplay is ultimately controlled by the browser and the user's settings. The page cannot bypass that policy. Where autoplay is blocked, the player exposes a button whose click calls `playVideo()` directly in the user interaction handler.

## Validation performed on this package

- TypeScript/TSX transpile syntax check: passed.
- 11 targeted static assertions for preload, synchronous-ready path, autoplay request, inline playback, autoplay-blocked fallback, iframe permissions, and preservation of existing player behavior: passed.
- ZIP integrity/content checks: passed.

A complete Next.js production build and playback test on physical iOS/Android devices must still be run in the project's configured environment. A static check cannot certify third-party video availability, browser policy, or a particular video's embedding permissions.
