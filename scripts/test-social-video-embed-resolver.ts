/**
 * Fast resolver regression tests. No database, network, or environment setup.
 * Run: npx tsx scripts/test-social-video-embed-resolver.ts
 */
import { parseSocialVideo } from '../src/lib/social-video'

const cases: Array<{ name: string; url: string; provider: string; mode: string }> = [
  { name: 'YouTube watch', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', provider: 'youtube', mode: 'iframe' },
  { name: 'YouTube short', url: 'https://youtu.be/dQw4w9WgXcQ', provider: 'youtube', mode: 'iframe' },
  { name: 'Facebook watch', url: 'https://www.facebook.com/watch/?v=1234567890123', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook share/v', url: 'https://www.facebook.com/share/v/AbC123xyZ/', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook share/r', url: 'https://www.facebook.com/share/r/AbC123xyZ/', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook share/p', url: 'https://www.facebook.com/share/p/AbC123xyZ/', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook reel', url: 'https://www.facebook.com/reel/1234567890123', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook story.php', url: 'https://www.facebook.com/story.php?story_fbid=1234567890123&id=1000123456789', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook permalink.php', url: 'https://www.facebook.com/permalink.php?story_fbid=1234567890123&id=1000123456789', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook mobile host', url: 'https://m.facebook.com/watch/?v=1234567890123', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook web host', url: 'https://web.facebook.com/reel/1234567890123', provider: 'facebook', mode: 'iframe' },
  { name: 'Facebook group post', url: 'https://www.facebook.com/groups/123456/posts/987654321098765/', provider: 'facebook', mode: 'iframe' },
  { name: 'Instagram Reel', url: 'https://www.instagram.com/reel/CxYzAbCdEfG/', provider: 'instagram', mode: 'iframe' },
  { name: 'TikTok canonical', url: 'https://www.tiktok.com/@scout2015/video/6718335390845095173', provider: 'tiktok', mode: 'iframe' },
  { name: 'TikTok short', url: 'https://vm.tiktok.com/ZMxyz123/', provider: 'tiktok', mode: 'iframe' },
  { name: 'Vimeo', url: 'https://vimeo.com/76979871', provider: 'vimeo', mode: 'iframe' },
  { name: 'Twitch video', url: 'https://www.twitch.tv/videos/123456789', provider: 'twitch', mode: 'iframe' },
  { name: 'Loom', url: 'https://www.loom.com/share/0123456789abcdef', provider: 'loom', mode: 'iframe' },
  { name: 'Wistia', url: 'https://fast.wistia.net/medias/abcde12345', provider: 'wistia', mode: 'iframe' },
  { name: 'Streamable', url: 'https://streamable.com/abcd1234', provider: 'streamable', mode: 'iframe' },
  { name: 'Bilibili standard route', url: 'https://www.bilibili.com/video/BV1xx411c7mD', provider: 'bilibili', mode: 'iframe' },
  { name: 'Bilibili English localized route (user URL)', url: 'https://www.bilibili.com/en/video/BV1bTCxz1EwZ/?share_source=copy_web', provider: 'bilibili', mode: 'iframe' },
  { name: 'Facebook share post (user URL)', url: 'https://www.facebook.com/share/p/1CaQYNGJK9/', provider: 'facebook', mode: 'iframe' },
  { name: 'Rutube', url: 'https://rutube.ru/video/12345678-abcd-1234-abcd-123456789012/', provider: 'rutube', mode: 'iframe' },
  { name: 'Pinterest', url: 'https://www.pinterest.com/pin/123456789012345678/', provider: 'pinterest', mode: 'iframe' },
  { name: 'Google Drive', url: 'https://drive.google.com/file/d/1abcdefghijklmno/view', provider: 'googledrive', mode: 'iframe' },
  { name: 'Internet Archive', url: 'https://archive.org/details/example_video', provider: 'archive', mode: 'iframe' },
  { name: 'Direct MP4', url: 'https://cdn.example.com/sample.mp4', provider: 'direct', mode: 'file' },
]

let failures = 0
for (const item of cases) {
  const result = parseSocialVideo(item.url)
  let passed = !!result && result.provider === item.provider && result.mode === item.mode
  if (passed && item.name.includes('Bilibili English localized')) {
    passed = result!.videoId === 'BV1bTCxz1EwZ' && result!.embedUrl.includes('bvid=BV1bTCxz1EwZ')
  }
  if (passed && item.name.includes('Facebook share post')) {
    passed = result!.videoId === '1CaQYNGJK9' && result!.embedUrl.includes(encodeURIComponent(item.url))
  }
  console.log(`${passed ? 'PASS' : 'FAIL'} ${item.name}${result ? ` → ${result.provider}/${result.mode}` : ' → rejected'}`)
  if (!passed) failures++
}

console.log(`\n${cases.length - failures}/${cases.length} URL resolver tests passed.`)
if (failures) process.exit(1)
