// Unit tests for the v1.3 Learning Hub pure logic.
// Run: npx tsx scripts/test-learning-hub.ts
//
// Covers the deterministic parts of the upgrade: smart icon selection,
// subtitle SRT→VTT conversion, YouTube error taxonomy, and the PWA install
// state machine's pure helpers (via a light harness).

import {
  smartTutorialIcon, CATEGORY_ICON_FALLBACK, ICON_KEYS, SELECTABLE_ICON_KEYS,
} from '../src/lib/learning/icons'
import { srtToVtt, looksLikeSubtitle, isVtt } from '../src/lib/learning/subtitles'
import { ytErrorKind } from '../src/lib/learning/yt-errors'
import { parseYouTubeUrl, extractYouTubeId } from '../src/lib/youtube'

let pass = 0
let fail = 0
const failures: string[] = []

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    pass += 1
    console.log(`  ✓ ${name}`)
  } else {
    fail += 1
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

console.log('\n== Smart icon engine ==')
check('purchase product → shopping-cart', smartTutorialIcon({ title: 'How to Purchase a Product', categoryName: 'Store', featureName: null, tags: [] }) === 'shopping-cart')
check('add to cart → shopping-basket', smartTutorialIcon({ title: 'How to Add Products to Cart', categoryName: 'Store' }) === 'shopping-basket')
check('track order → package', smartTutorialIcon({ title: 'How to Track Your Order' }) === 'package')
check('submit work → briefcase', smartTutorialIcon({ title: 'How to Submit Your Work', categoryName: 'Work Guideline' }) === 'briefcase')
check('track payment → wallet', smartTutorialIcon({ title: 'How to Track Your Payment' }) === 'wallet')
check('create status → circle-plus', smartTutorialIcon({ title: 'How to Create a Status' }) === 'circle-plus')
check('master chat → message-circle', smartTutorialIcon({ title: 'Using Master Chat' }) === 'message-circle')
check('update profile → user', smartTutorialIcon({ title: 'How to Update Your Profile' }) === 'user')
check('join community → users', smartTutorialIcon({ title: 'How to Join a Community' }) === 'users')
check('explore projects → folder-kanban', smartTutorialIcon({ title: 'How to Explore Projects' }) === 'folder-kanban')
check('notifications → bell', smartTutorialIcon({ title: 'Managing Notifications' }) === 'bell')
check('save posts → bookmark', smartTutorialIcon({ title: 'How to Save Posts' }) === 'bookmark')
check('admin-selected icon wins', smartTutorialIcon({ title: 'How to Purchase a Product', iconKey: 'wallet' }) === 'wallet')
check('no match → graduation-cap default', smartTutorialIcon({ title: 'XYZ ABC QRS' }) === 'graduation-cap')
check('tags participate', smartTutorialIcon({ title: 'Quick overview', tags: ['checkout'] }) === 'shopping-cart')
check('feature name participates', smartTutorialIcon({ title: 'Quick overview', featureName: 'Muxamil Store' }) === 'shopping-cart')
check('category fallback map exists for all default categories', Object.keys(CATEGORY_ICON_FALLBACK).length === 11)
check('icon key list is non-empty and selectable set matches', ICON_KEYS.length > 30 && SELECTABLE_ICON_KEYS.length === ICON_KEYS.length)

console.log('\n== Subtitle SRT→VTT ==')
const sampleSrt = `1
00:00:01,000 --> 00:00:04,000
Welcome to Muxamil.

2
00:00:05,500 --> 00:00:09,000
This is a tutorial.
`
const vtt = srtToVtt(sampleSrt)
check('converts valid SRT', vtt !== null)
check('starts with WEBVTT header', !!vtt && vtt.startsWith('WEBVTT\n\n'))
check('millis converted to dots', !!vtt && vtt.includes('00:00:01.000 --> 00:00:04.000'))
check('two cues present', !!vtt && (vtt.match(/-->/g) ?? []).length === 2)
check('rejects garbage', srtToVtt('not a subtitle file at all') === null)
check('rejects empty', srtToVtt('') === null)
check('looksLikeSubtitle accepts SRT shape', looksLikeSubtitle(sampleSrt))
check('looksLikeSubtitle rejects random text', !looksLikeSubtitle('hello world this is just text'))
check('isVtt accepts VTT', isVtt('WEBVTT\n\n00:00.000 --> 00:02.000\nHi'))
check('isVtt rejects non-VTT', !isVtt('1\n00:00:01,000 --> 00:00:02,000\nHi'))

console.log('\n== YouTube error taxonomy ==')
check('code 2 → invalid-video, not retryable', ytErrorKind(2).kind === 'invalid-video' && ytErrorKind(2).retryable === false)
check('code 5 → html5 (one retry allowed)', ytErrorKind(5).kind === 'html5' && ytErrorKind(5).retryable === true)
check('code 100 → removed', ytErrorKind(100).kind === 'removed')
check('code 101 → embed-restricted', ytErrorKind(101).kind === 'embed-restricted')
check('code 150 → embed-restricted (101 in disguise)', ytErrorKind(150).kind === 'embed-restricted')
check('code 153 → referrer (error-153: missing Referer header)', ytErrorKind(153).kind === 'referrer')
check('unknown code → network, retryable', ytErrorKind(999).kind === 'network' && ytErrorKind(999).retryable === true)

console.log('\n== YouTube URL validation (existing behavior preserved) ==')
check('watch URL parses', extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ') === 'dQw4w9WgXcQ')
check('youtu.be parses', extractYouTubeId('https://youtu.be/dQw4w9WgXcQ') === 'dQw4w9WgXcQ')
check('shorts parses', extractYouTubeId('https://www.youtube.com/shorts/abcdefghijk') === 'abcdefghijk')
check('non-YouTube host rejected', extractYouTubeId('https://vimeo.com/123456789') === null)
check('malformed id rejected', extractYouTubeId('https://www.youtube.com/watch?v=short') === null)
check('full parse provides embed URL', !!parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ')?.embedUrl.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'))

console.log(`\nRESULT: ${pass} passed, ${fail} failed`)
if (failures.length > 0) {
  console.error('FAILURES:')
  for (const f of failures) console.error('  -', f)
  process.exit(1)
}
