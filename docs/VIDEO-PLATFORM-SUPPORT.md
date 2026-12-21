# Muxamil.co shared video platform support

## Scope

All existing video-enabled surfaces use the shared resolver in `src/lib/social-video.ts` and the shared responsive player in `src/components/app/components/social-video-embed.tsx` where a URL-based video is rendered. Existing uploaded media remains on the native HTML5 `<video>` path, with intrinsic aspect ratio preserved.

Coverage includes:

- Official posts and admin post composer.
- Community posts: video URLs in post text and the separate optional `linkUrl` field; uploaded video attachments.
- Statuses: uploaded media and linked platform URLs.
- Project video URLs and the admin project editor preview.
- Work Hub / Work Guideline tutorial steps and admin video editor.
- Learning Hub / Website Features video tutorials.
- Direct-message text links and video attachments.
- Generic post/link attachments rendered by the shared media renderer.

## Resolver coverage

The registry contains 147 domain entries, 146 unique host patterns, and 121 unique provider labels. The resolver test set covers Facebook share/reel/watch URLs, Instagram Reels, TikTok, YouTube, Vimeo, X/Twitter, Reddit, Rumble, TED, Twitch, KICK, Loom, Wistia, Streamable, Bilibili, Pinterest, Google Drive, direct MP4/MOV/M4V files, and recognized external-provider fallback.

## Playback behavior

- A provider with a known safe public player adapter is embedded in the shared player.
- Direct browser-playable MP4/WebM/OGV/OGG/M4V/MOV links use the native video element.
- Recognized providers without a stable public embed adapter are accepted, labelled, and shown with an **Open original video** action.
- The same top-level CSP `frame-src` allowlist is maintained in `next.config.ts` and `src/proxy.ts` for providers that are embedded.
- Video frames preserve their aspect ratio and are height-capped for mobile/desktop viewports. Native uploads use `object-contain` and intrinsic dimensions; controls are not covered by status navigation overlays.

## Important provider limits

A recognized URL is not a promise that the source will play inside Muxamil. Providers may disable embedding, require login, enforce age/region restrictions, delete the video, or change/retire their embed API. The fallback opens the original provider instead of attempting unsafe or undocumented iframe URLs. Dailymotion's current player also requires `NEXT_PUBLIC_DAILYMOTION_PLAYER_ID` for inline embed; without it, links remain accepted and open at Dailymotion.

## Verification performed

- TypeScript/TSX syntax parse: all 492 files under `src` passed.
- Resolver examples: 24 cases passed, including the screenshot's Facebook `share/v` URL.
- Domain registry smoke check: all 147 registry entries resolved to a supported `SocialVideo` result.
- CSP parity: `next.config.ts` and `src/proxy.ts` both contain the same 25 `frame-src` sources.
- Full `npm run build`: not verified in this environment; `npm ci` timed out while installing dependencies. Run the normal production build on the Windows project after installing the lockfile dependencies before deployment.
