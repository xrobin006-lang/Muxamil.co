# Muxamil.co shared video platform support

## Shared playback architecture

Every existing URL-based video surface routes through `src/lib/social-video.ts` and `src/components/app/components/social-video-embed.tsx`. The player re-parses the original URL at render time so legacy records saved with an old `mode: "external"` value can use a newer official embed adapter without rewriting database rows. Native uploads remain on the existing HTML5 `<video>` paths.

Coverage includes Official Posts and the admin composer, community posts and link attachments, statuses, project video URLs, Work Hub / Work Guideline tutorials, Learning Hub / Website Features tutorials, direct-message links and attachments, and generic media rendering.

## Inline player adapters

The resolver generates official player URLs for recognized public content from YouTube, Facebook, Instagram, Vimeo, TikTok, Twitch, KICK, Loom, Wistia, Streamable, Bilibili, Rutube, Pinterest, Google Drive, Internet Archive, and configured Dailymotion. X/Twitter, Reddit, Rumble, TED, Bunny Stream and Cloudflare Stream also have provider-specific iframe paths when their URL contains the required public identifier. Direct MP4/WebM/OGV/OGG/M4V/MOV media uses native HTML5 playback.

Facebook public video/story/share permalinks are re-resolved on Play through Meta's official oEmbed Video endpoint; public post oEmbed is tried for video-bearing share/story permalinks. TikTok short links are expanded through TikTok's official oEmbed API. The returned HTML is never injected into the page: only an iframe `src` from an exact provider allowlist is accepted. Resolution is performed after the visitor presses Play to avoid making a provider API request for every video merely rendered in a feed. Successful server resolutions are cached for ten minutes; the local route is rate-limited.

Meta announced tokenless access for Facebook Video, Facebook Post and Instagram oEmbed APIs from June 15, 2026, with a 1,000-request-per-hour limit per endpoint for tokenless requests. The implementation uses these endpoints only for public embed resolution; private content and disabled embeds are not bypassed. See Meta's [oEmbed Video](https://developers.facebook.com/docs/graph-api/reference/oembed-video/) and [oEmbed Post](https://developers.facebook.com/docs/graph-api/reference/oembed-post/) documentation. TikTok short-link expansion follows its [official oEmbed API](https://developers.tiktok.com/docs/en/embed-videos/) and the current [Embed Player](https://developers.tiktok.com/docs/en/embed-player) URL format.

## Recognized links are not all embeddable links

The domain registry accepts many additional provider URLs so they can be recognized and labelled, but this does **not** mean every registered domain has a working inline player adapter. Provider pages that lack a stable documented player URL, private/login-only videos, age/region-restricted content, deleted videos, or content with embedding disabled cannot be made playable by changing Muxamil's code. Dailymotion requires `NEXT_PUBLIC_DAILYMOTION_PLAYER_ID`. The current Facebook Embedded Video Player documentation also lists desktop-site availability, so mobile behavior depends on the provider's current embed response and must be tested against real public content.

Muxamil does not scrape protected media files, bypass authentication, proxy provider streams, or inject arbitrary iframe HTML. When the provider refuses embedding, the UI reports the limitation and keeps the original link as an explicit fallback rather than pretending the video is playing inside Muxamil.

## Responsive playback

The common iframe frame preserves landscape or portrait aspect ratio, constrains height to the viewport, fills the available card width, and enables fullscreen/picture-in-picture controls where the provider supports them. Native uploads use `object-contain` and the browser's media controls. All iframes use a title, strict referrer policy, lazy loading, and allow only the provider capabilities needed by the player. CSP frame sources remain explicitly allow-listed in both `next.config.ts` and `src/proxy.ts`.

## Verification status

- Added 26 deterministic resolver smoke cases across YouTube, Facebook `share/v`, `share/r`, `share/p`, `story.php`, `permalink.php`, group post permalinks, mobile/web Facebook hostnames, Instagram, TikTok short/canonical URLs, Vimeo, Twitch, Loom, Wistia, Streamable, Bilibili, Rutube, Pinterest, Google Drive, Internet Archive, and direct MP4.
- The client player now re-resolves stale persisted video metadata before choosing the rendering mode.
- Added a server-side official oEmbed resolver for Facebook and TikTok short links, with URL/iframe host validation, timeout, cache, and per-IP rate limit.
- A complete Next.js build and live browser playback against public examples on desktop/tablet/mobile must still be run from the fully installed project before deployment. No production deployment or database mutation is part of this patch.
