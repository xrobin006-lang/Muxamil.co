/**
 * Unit tests for the 2026-12-10 advanced platform features.
 * Pure-logic coverage (no DB / network): YouTube parsing, social video
 * allowlist, PKT date math, status item validation, viewer keys.
 *
 * Run: npx tsx scripts/test-new-features.ts
 */

// Pure-logic tests: the stores import supabase for their runtime pieces, so
// provide placeholder env before module load (no network calls are made).
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://test.supabase.co'
process.env.SUPABASE_SECRET_KEY ??= 'test-key'

import {
  extractYouTubeId,
  parseYouTubeUrl,
  sanitizeExternalLink,
} from '../src/lib/youtube'
import { parseSocialVideo, SOCIAL_VIDEO_LABELS } from '../src/lib/social-video'
import { pktDateString, pktDateDaysAgo, pktDayRange, parseDateFilter } from '../src/lib/pkt'
import { buildStatusItem, viewerKey } from '../src/lib/status-store'

let passed = 0
let failed = 0

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++
  } else {
    failed++
    console.error(`  ✘ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

function eq<T>(name: string, actual: T, expected: T) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  check(name, ok, ok ? undefined : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}

// ---------------------------------------------------------------------------
// 1. YouTube URL parsing (spec §4.2C / §5.5)
// ---------------------------------------------------------------------------
console.log('▶ YouTube URL parsing')

check('watch?v= form', extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ') === 'dQw4w9WgXcQ')
check('youtu.be form', extractYouTubeId('https://youtu.be/dQw4w9WgXcQ') === 'dQw4w9WgXcQ')
check('embed form', extractYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ') === 'dQw4w9WgXcQ')
check('shorts form', extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ') === 'dQw4w9WgXcQ')
check('music.youtube.com', extractYouTubeId('https://music.youtube.com/watch?v=dQw4w9WgXcQ') === 'dQw4w9WgXcQ')
check('watch with extra params', extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s&list=PLxyz') === 'dQw4w9WgXcQ')
check('bare ?v= form', extractYouTubeId('https://youtube.com/?v=dQw4w9WgXcQ') === 'dQw4w9WgXcQ')

// Rejections
check('rejects vimeo', extractYouTubeId('https://vimeo.com/123456789') === null)
check('rejects javascript:', extractYouTubeId('javascript:alert(1)') === null)
check('rejects data:', extractYouTubeId('data:text/html,x') === null)
check('rejects non-youtube host', extractYouTubeId('https://evil.example.com/watch?v=dQw4w9WgXcQ') === null)
check('rejects missing id', extractYouTubeId('https://www.youtube.com/watch') === null)
check('rejects too-short id', extractYouTubeId('https://youtu.be/short') === null)
check('rejects iframe html', extractYouTubeId('<iframe src="x">') === null)
check('rejects empty', extractYouTubeId('') === null)

const parsed = parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ')
check('parsed watchUrl', !!parsed && parsed.watchUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
check('parsed embed is nocookie', !!parsed && parsed.embedUrl.startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'))
check('parsed thumbnail', !!parsed && parsed.thumbnailUrl === 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')

// ---------------------------------------------------------------------------
// 2. Social video allowlist (spec Part 8)
// ---------------------------------------------------------------------------
console.log('▶ Social video allowlist')

const yt = parseSocialVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
check('youtube accepted', !!yt && yt.provider === 'youtube')
check('youtube embed generated', !!yt && yt.embedUrl.startsWith('https://www.youtube-nocookie.com/embed/'))

const vimeo = parseSocialVideo('https://vimeo.com/76979871')
check('vimeo accepted', !!vimeo && vimeo.provider === 'vimeo' && vimeo.videoId === '76979871')

const fb = parseSocialVideo('https://www.facebook.com/watch/?v=1234567890123')
check('facebook watch accepted', !!fb && fb.provider === 'facebook' && fb.videoId === '1234567890123')

const fbReel = parseSocialVideo('https://www.facebook.com/reel/1234567890123')
check('facebook reel accepted', !!fbReel && fbReel.provider === 'facebook')
check('facebook share/v gets inline player', (() => { const v = parseSocialVideo('https://www.facebook.com/share/v/AbC123xyZ/'); return v?.provider === 'facebook' && v.mode === 'iframe' && v.embedUrl.includes('/plugins/video.php') })())
check('facebook share/r gets inline player', (() => { const v = parseSocialVideo('https://www.facebook.com/share/r/AbC123xyZ/'); return v?.provider === 'facebook' && v.mode === 'iframe' && v.aspectRatio === '9:16' })())
check('facebook share/p routed through public post resolver', (() => { const v = parseSocialVideo('https://www.facebook.com/share/p/AbC123xyZ/'); return v?.provider === 'facebook' && v.mode === 'iframe' })())
check('facebook story.php permalink accepted', (() => { const v = parseSocialVideo('https://www.facebook.com/story.php?story_fbid=1234567890123&id=1000123456789'); return v?.provider === 'facebook' && v.mode === 'iframe' && v.videoId === '1234567890123' })())
check('facebook permalink.php accepted', (() => { const v = parseSocialVideo('https://www.facebook.com/permalink.php?story_fbid=1234567890123&id=1000123456789'); return v?.provider === 'facebook' && v.mode === 'iframe' })())
check('facebook mobile host accepted', (() => { const v = parseSocialVideo('https://m.facebook.com/watch/?v=1234567890123'); return v?.provider === 'facebook' && v.mode === 'iframe' })())
check('facebook web host accepted', (() => { const v = parseSocialVideo('https://web.facebook.com/reel/1234567890123'); return v?.provider === 'facebook' && v.mode === 'iframe' })())
check('facebook group post permalink accepted', (() => { const v = parseSocialVideo('https://www.facebook.com/groups/123456/posts/987654321098765/'); return v?.provider === 'facebook' && v.mode === 'iframe' })())
check('TikTok short URL accepted for canonicalization', (() => { const v = parseSocialVideo('https://vm.tiktok.com/ZMxyz123/'); return v?.provider === 'tiktok' && v.mode === 'iframe' && v.embedUrl === '' })())

const ig = parseSocialVideo('https://www.instagram.com/reel/CxYzAbCdEfG/')
check('instagram reel accepted', !!ig && ig.provider === 'instagram' && ig.videoId === 'CxYzAbCdEfG')

check('rejects random host', parseSocialVideo('https://example.com/video/123') === null)
check('rejects youtube playlist only', parseSocialVideo('https://www.youtube.com/playlist?list=PLxyz') === null)
check('rejects javascript:', parseSocialVideo('javascript:alert(1)') === null)
check('rejects empty', parseSocialVideo('') === null)
check('provider labels exist', Object.keys(SOCIAL_VIDEO_LABELS).length >= 16)

// ---------------------------------------------------------------------------
// 3. Pakistan timezone math (spec §7.3)
// ---------------------------------------------------------------------------
console.log('▶ PKT date math')

// Fixed reference: 2026-12-10 12:00 UTC == 2026-12-10 17:00 PKT
const now = new Date('2026-12-10T12:00:00Z')
eq('pktDateString at 12:00 UTC', pktDateString(now), '2026-12-10')
// 2026-12-10 18:30 UTC == 2026-12-10 23:30 PKT — same PKT date
eq('pktDateString late UTC', pktDateString(new Date('2026-12-10T18:30:00Z')), '2026-12-10')
// 2026-12-10 19:00 UTC == 2026-12-11 00:00 PKT — NEXT PKT date
eq('pktDateString rolls over at 19:00 UTC', pktDateString(new Date('2026-12-10T19:00:00Z')), '2026-12-11')

eq('yesterday', pktDateDaysAgo(1, now), '2026-12-09')

const range = pktDayRange('2026-12-10')!
eq('PKT day start (UTC)', range.start.toISOString(), '2026-12-09T19:00:00.000Z')
eq('PKT day end (UTC)', range.end.toISOString(), '2026-12-10T19:00:00.000Z')
check('invalid date rejected', pktDayRange('2026-13-45') === null)
check('garbage rejected', pktDayRange('not-a-date') === null)

eq('parse today', parseDateFilter('today', now), { kind: 'date', date: '2026-12-10' })
eq('parse yesterday', parseDateFilter('yesterday', now), { kind: 'date', date: '2026-12-09' })
eq('parse explicit', parseDateFilter('2026-11-01', now), { kind: 'date', date: '2026-11-01' })
eq('parse none', parseDateFilter('', now), { kind: 'none' })
eq('parse garbage → none', parseDateFilter('zzz', now), { kind: 'none' })

// Edge: 'today' at 18:59 UTC is still the same PKT date
eq('today at 18:59 UTC', parseDateFilter('today', new Date('2026-12-10T18:59:00Z')), { kind: 'date', date: '2026-12-10' })
// Edge: 'today' at 19:01 UTC is the NEXT PKT date
eq('today at 19:01 UTC', parseDateFilter('today', new Date('2026-12-10T19:01:00Z')), { kind: 'date', date: '2026-12-11' })

// ---------------------------------------------------------------------------
// 4. Status item validation (spec §4.2/§4.3/§4.6)
// ---------------------------------------------------------------------------
console.log('▶ Status item validation')

const NOW = new Date('2026-12-10T12:00:00Z')
const base = { visibility: 'public' as const }

// image
const img = buildStatusItem('u1', {
  ...base,
  kind: 'image',
  mediaUrl: 'https://xyz.supabase.co/storage/v1/object/public/mux-post-images/posts/u1/123-file.jpg',
  mimeType: 'image/jpeg',
}, NOW)
check('image ok', img.ok)
if (img.ok) {
  eq('default 24h expiry', Date.parse(img.item.expiresAt) - Date.parse(img.item.createdAt), 24 * 60 * 60 * 1000)
}

// image rejected: non-storage URL
check('image rejects non-supabase url', !buildStatusItem('u1', { ...base, kind: 'image', mediaUrl: 'https://evil.com/x.jpg', mimeType: 'image/jpeg' }, NOW).ok)
check('image rejects wrong mime', !buildStatusItem('u1', { ...base, kind: 'image', mediaUrl: 'https://xyz.supabase.co/x.jpg', mimeType: 'video/mp4' }, NOW).ok)

// custom expiry
const ext = buildStatusItem('u1', { ...base, kind: 'text', text: 'hi', expiresInH: 48 }, NOW)
check('48h expiry ok', ext.ok)
if (ext.ok) eq('48h expiry value', Date.parse(ext.item.expiresAt) - Date.parse(ext.item.createdAt), 48 * 60 * 60 * 1000)
check('expiry below 1h rejected', !buildStatusItem('u1', { ...base, kind: 'text', text: 'hi', expiresInH: 0.5 }, NOW).ok)
check('expiry above 168h rejected', !buildStatusItem('u1', { ...base, kind: 'text', text: 'hi', expiresInH: 200 }, NOW).ok)

// youtube
const ytStatus = buildStatusItem('u1', { ...base, kind: 'youtube', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' }, NOW)
check('youtube ok', ytStatus.ok)
if (ytStatus.ok) eq('youtube canonical url', ytStatus.item.youtubeUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
check('youtube rejects bad url', !buildStatusItem('u1', { ...base, kind: 'youtube', youtubeUrl: 'https://vimeo.com/1' }, NOW).ok)

// text
check('empty text rejected', !buildStatusItem('u1', { ...base, kind: 'text', text: '   ' }, NOW).ok)
check('text >700 rejected', !buildStatusItem('u1', { ...base, kind: 'text', text: 'x'.repeat(701) }, NOW).ok)
const txt = buildStatusItem('u1', { ...base, kind: 'text', text: 'hello', textAlign: 'left', textBg: '#052e16' }, NOW)
check('text ok with bg/align', txt.ok)
if (txt.ok) {
  eq('text align kept', txt.item.textAlign, 'left')
  eq('text bg kept', txt.item.textBg, '#052e16')
}
check('bad bg hex dropped to null', (() => {
  const t = buildStatusItem('u1', { ...base, kind: 'text', text: 'x', textBg: 'javascript:' }, NOW)
  return t.ok && t.item.textBg === null
})())

// link
const link = buildStatusItem('u1', { ...base, kind: 'link', linkUrl: 'https://example.com/page', linkTitle: 'Example', linkDesc: 'A page' }, NOW)
check('link ok', link.ok)
check('link rejects javascript:', !buildStatusItem('u1', { ...base, kind: 'link', linkUrl: 'javascript:alert(1)' }, NOW).ok)
check('link rejects relative', !buildStatusItem('u1', { ...base, kind: 'link', linkUrl: '/relative/path' }, NOW).ok)

// external link sanitizer
check('sanitizeExternalLink ok', sanitizeExternalLink('https://example.com') === 'https://example.com/')
check('sanitizeExternalLink rejects js', sanitizeExternalLink('javascript:alert(1)') === null)

// ---------------------------------------------------------------------------
// 5. Viewer keys (privacy-conscious anonymous identity)
// ---------------------------------------------------------------------------
console.log('▶ Viewer keys')

eq('user key', viewerKey('12345678-1234-1234-1234-123456789012', null), 'u:12345678-1234-1234-1234-123456789012')
check('anon key is hashed (not raw)', viewerKey(null, 'abcdefghijklmnopqrstuv')?.startsWith('a:') === true)
check('anon key not raw value', viewerKey(null, 'abcdefghijklmnopqrstuv') !== 'a:abcdefghijklmnopqrstuv')
check('bad anon id → null', viewerKey(null, 'short') === null)

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log('')
console.log(`✔ ${passed} passed, ✘ ${failed} failed`)
if (failed > 0) {
  process.exit(1)
}
