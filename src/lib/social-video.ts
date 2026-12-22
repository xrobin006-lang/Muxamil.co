import { parseYouTubeUrl } from './youtube'

/**
 * Shared safe video URL resolver for all Muxamil video-enabled surfaces.
 *
 * We recognize 100+ common video/social/hosting platforms. Only providers with
 * a stable, documented, allow-listed player URL are embedded inside Muxamil.
 * Other recognized URLs are accepted and shown with an "Open original video"
 * action. This distinction is deliberate: a URL can be valid while its owner
 * disables third-party embedding, requires login, or restricts playback by
 * region. Muxamil never promises to bypass those provider-side restrictions.
 */

export type SocialVideoProvider =
  | 'youtube' | 'facebook' | 'instagram' | 'vimeo' | 'tiktok'
  | 'dailymotion' | 'twitch' | 'kick' | 'loom' | 'wistia'
  | 'streamable' | 'bilibili' | 'rutube' | 'pinterest'
  | 'googledrive' | 'archive' | 'direct' | 'external'

export type SocialVideoMode = 'iframe' | 'file' | 'external'
export type SocialVideoAspectRatio = '16:9' | '9:16' | 'auto'

export type SocialVideo = {
  provider: SocialVideoProvider
  platformName: string
  mode: SocialVideoMode
  url: string
  /** Generated only by this resolver; never accepted from the client. */
  embedUrl: string
  videoId: string
  aspectRatio: SocialVideoAspectRatio
}

type PlatformEntry = { host: string; name: string }

/**
 * 100+ known platform domains. These domains are accepted as video links.
 * Entries without a dedicated safe iframe adapter use external-link fallback.
 */
export const SUPPORTED_VIDEO_PLATFORMS: readonly PlatformEntry[] = [
  { host: 'youtube.com', name: 'YouTube' }, { host: 'youtu.be', name: 'YouTube' }, { host: 'youtube-nocookie.com', name: 'YouTube' },
  { host: 'facebook.com', name: 'Facebook' }, { host: 'fb.watch', name: 'Facebook' },
  { host: 'instagram.com', name: 'Instagram' }, { host: 'instagr.am', name: 'Instagram' },
  { host: 'tiktok.com', name: 'TikTok' }, { host: 'vm.tiktok.com', name: 'TikTok' },
  { host: 'vimeo.com', name: 'Vimeo' }, { host: 'dailymotion.com', name: 'Dailymotion' },
  { host: 'dai.ly', name: 'Dailymotion' }, { host: 'twitch.tv', name: 'Twitch' },
  { host: 'kick.com', name: 'Kick' }, { host: 'x.com', name: 'X' },
  { host: 'twitter.com', name: 'X / Twitter' }, { host: 'platform.twitter.com', name: 'X / Twitter' }, { host: 'reddit.com', name: 'Reddit' }, { host: 'redditmedia.com', name: 'Reddit' },
  { host: 'redd.it', name: 'Reddit' }, { host: 'pinterest.com', name: 'Pinterest' },
  { host: 'pin.it', name: 'Pinterest' }, { host: 'threads.net', name: 'Threads' },
  { host: 'snapchat.com', name: 'Snapchat' }, { host: 'tumblr.com', name: 'Tumblr' },
  { host: 'bsky.app', name: 'Bluesky' }, { host: 'streamable.com', name: 'Streamable' },
  { host: 'loom.com', name: 'Loom' }, { host: 'wistia.com', name: 'Wistia' },
  { host: 'wistia.net', name: 'Wistia' }, { host: 'wi.st', name: 'Wistia' },
  { host: 'sproutvideo.com', name: 'SproutVideo' }, { host: 'vidyard.com', name: 'Vidyard' },
  { host: 'brightcove.com', name: 'Brightcove' }, { host: 'brightcove.net', name: 'Brightcove' },
  { host: 'jwplayer.com', name: 'JW Player' }, { host: 'jwplatform.com', name: 'JW Platform' },
  { host: 'kaltura.com', name: 'Kaltura' }, { host: 'kaltura.net', name: 'Kaltura' },
  { host: 'panopto.com', name: 'Panopto' }, { host: 'mediasite.com', name: 'Mediasite' },
  { host: 'dacast.com', name: 'Dacast' }, { host: 'wowza.com', name: 'Wowza' },
  { host: 'cloudflarestream.com', name: 'Cloudflare Stream' }, { host: 'mediadelivery.net', name: 'Bunny Stream' },
  { host: 'bunnycdn.com', name: 'Bunny CDN' }, { host: 'b-cdn.net', name: 'Bunny CDN' },
  { host: 'mux.com', name: 'Mux' }, { host: 'api.video', name: 'api.video' },
  { host: 'rumble.com', name: 'Rumble' }, { host: 'odysee.com', name: 'Odysee' }, { host: 'ted.com', name: 'TED' }, { host: 'embed.ted.com', name: 'TED' },
  { host: 'peertube.tv', name: 'PeerTube' }, { host: 'framatube.org', name: 'PeerTube' },
  { host: 'tilvids.com', name: 'PeerTube' }, { host: 'tube.tchncs.de', name: 'PeerTube' },
  { host: 'bilibili.com', name: 'Bilibili' }, { host: 'b23.tv', name: 'Bilibili' },
  { host: 'youku.com', name: 'Youku' }, { host: 'iqiyi.com', name: 'iQIYI' },
  { host: 'v.qq.com', name: 'Tencent Video' }, { host: 'mgtv.com', name: 'Mango TV' },
  { host: 'ixigua.com', name: 'Xigua Video' }, { host: 'douyin.com', name: 'Douyin' },
  { host: 'kuaishou.com', name: 'Kuaishou' }, { host: 'nicovideo.jp', name: 'Niconico' },
  { host: 'niconico.com', name: 'Niconico' }, { host: 'rutube.ru', name: 'Rutube' },
  { host: 'vk.com', name: 'VK Video' }, { host: 'vkvideo.ru', name: 'VK Video' },
  { host: 'ok.ru', name: 'OK Video' }, { host: 'my.mail.ru', name: 'VK / Mail Video' },
  { host: 'dzen.ru', name: 'Dzen' }, { host: 'smotrim.ru', name: 'Smotrim' },
  { host: '1tv.ru', name: 'Channel One Russia' }, { host: 'yandex.ru', name: 'Yandex Video' },
  { host: 'giphy.com', name: 'GIPHY' }, { host: 'imgur.com', name: 'Imgur' },
  { host: 'flickr.com', name: 'Flickr' }, { host: '9gag.com', name: '9GAG' },
  { host: 'tenor.com', name: 'Tenor' }, { host: 'archive.org', name: 'Internet Archive' },
  { host: 'drive.google.com', name: 'Google Drive' }, { host: 'dropbox.com', name: 'Dropbox' },
  { host: '1drv.ms', name: 'OneDrive' }, { host: 'onedrive.live.com', name: 'OneDrive' },
  { host: 'sharepoint.com', name: 'SharePoint' }, { host: 'box.com', name: 'Box' },
  { host: 'mega.nz', name: 'MEGA' }, { host: 'mediafire.com', name: 'MediaFire' },
  { host: 'sendvid.com', name: 'Sendvid' }, { host: 'veoh.com', name: 'Veoh' },
  { host: 'newgrounds.com', name: 'Newgrounds' }, { host: 'bitchute.com', name: 'BitChute' },
  { host: 'brandnewtube.com', name: 'BrandNewTube' }, { host: 'minds.com', name: 'Minds' },
  { host: 'gettr.com', name: 'GETTR' }, { host: 'gab.com', name: 'Gab' },
  { host: 'truthsocial.com', name: 'Truth Social' }, { host: 'banned.video', name: 'Banned.video' },
  { host: 'brighteon.com', name: 'Brighteon' }, { host: 'frankspeech.com', name: 'FrankSpeech' },
  { host: 'hulu.com', name: 'Hulu' }, { host: 'netflix.com', name: 'Netflix' },
  { host: 'primevideo.com', name: 'Prime Video' }, { host: 'disneyplus.com', name: 'Disney+' },
  { host: 'max.com', name: 'Max' }, { host: 'peacocktv.com', name: 'Peacock' },
  { host: 'paramountplus.com', name: 'Paramount+' }, { host: 'pluto.tv', name: 'Pluto TV' },
  { host: 'tubi.tv', name: 'Tubi' }, { host: 'crunchyroll.com', name: 'Crunchyroll' },
  { host: 'funimation.com', name: 'Funimation' }, { host: 'viki.com', name: 'Viki' },
  { host: 'ted.com', name: 'TED' }, { host: 'khanacademy.org', name: 'Khan Academy' },
  { host: 'coursera.org', name: 'Coursera' }, { host: 'edx.org', name: 'edX' },
  { host: 'udemy.com', name: 'Udemy' }, { host: 'skillshare.com', name: 'Skillshare' },
  { host: 'masterclass.com', name: 'MasterClass' }, { host: 'veed.io', name: 'VEED' },
  { host: 'kapwing.com', name: 'Kapwing' }, { host: 'canva.com', name: 'Canva' },
  { host: 'descript.com', name: 'Descript' }, { host: 'riverside.fm', name: 'Riverside' },
  { host: 'streamyard.com', name: 'StreamYard' }, { host: 'restream.io', name: 'Restream' },
  { host: 'substack.com', name: 'Substack' }, { host: 'patreon.com', name: 'Patreon' },
  { host: 'gumroad.com', name: 'Gumroad' }, { host: 'teachable.com', name: 'Teachable' },
  { host: 'thinkific.com', name: 'Thinkific' }, { host: 'kajabi.com', name: 'Kajabi' },
  { host: 'uscreen.tv', name: 'Uscreen' }, { host: 'podia.com', name: 'Podia' },
  { host: 'learnworlds.com', name: 'LearnWorlds' }, { host: 'metacafe.com', name: 'MetaCafe' },
  { host: 'd.tube', name: 'DTube' }, { host: 'wetransfer.com', name: 'WeTransfer' },
  { host: 'discord.com', name: 'Discord' }, { host: 'discordapp.com', name: 'Discord CDN' },
  { host: 't.me', name: 'Telegram' }, { host: 'telegram.org', name: 'Telegram' },
  { host: 'whatsapp.com', name: 'WhatsApp' }, { host: 'wa.me', name: 'WhatsApp' },
] as const

const PLATFORM_BY_HOST = new Map<string, string>(SUPPORTED_VIDEO_PLATFORMS.map((entry) => [entry.host, entry.name] as const))

function toUrl(raw: string): URL | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2000 || !/^https?:\/\//i.test(trimmed)) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (!url.hostname || !url.hostname.includes('.')) return null
    return url
  } catch {
    return null
  }
}

function hostMatches(host: string, root: string): boolean {
  return host === root || host.endsWith(`.${root}`)
}

function platformForHost(host: string): string | null {
  for (const [root, name] of PLATFORM_BY_HOST) {
    if (hostMatches(host, root)) return name
  }
  // Any self-hosted PeerTube server can use the standard web URL pattern.
  if (host.includes('.') && !['localhost', '127.0.0.1'].includes(host)) return null
  return null
}

function externalVideo(url: URL, platformName: string): SocialVideo {
  const cleanUrl = url.toString()
  return {
    provider: 'external', platformName, mode: 'external', url: cleanUrl,
    embedUrl: '', videoId: url.pathname.split('/').filter(Boolean).pop() || url.hostname,
    aspectRatio: 'auto',
  }
}

/** Parse and safely resolve a video link. Unknown hosts are rejected. */
export function parseSocialVideo(raw: string): SocialVideo | null {
  const u = toUrl(raw)
  if (!u) return null
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '')
  const rawUrl = u.toString()
  const segments = u.pathname.split('/').filter(Boolean)
  const first = (segments[0] || '').toLowerCase()
  const second = (segments[1] || '').toLowerCase()

  // Direct browser-playable media file. HLS/DASH playlists are not treated as
  // universal files because browser support differs by engine/device.
  if (/\.(mp4|webm|ogv|ogg|m4v|mov)$/i.test(u.pathname)) {
    return {
      provider: 'direct', platformName: 'Direct video', mode: 'file', url: rawUrl,
      embedUrl: '', videoId: segments[segments.length - 1] || 'video', aspectRatio: '16:9',
    }
  }

  // YouTube — privacy-enhanced player URL.
  const yt = parseYouTubeUrl(rawUrl)
  if (yt) {
    return { provider: 'youtube', platformName: 'YouTube', mode: 'iframe', url: yt.watchUrl, embedUrl: yt.embedUrl, videoId: yt.videoId, aspectRatio: '16:9' }
  }

  // Facebook public video/reel URLs and public video posts. Older stored
  // records may contain share.php/story.php/permalink.php URLs rather than a
  // numeric video URL; keep the complete permalink for Meta oEmbed resolution.
  if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch' || host === 'fb.com') {
    const queryVideoId = u.searchParams.get('v') || u.searchParams.get('video_id')
    const storyId = u.searchParams.get('story_fbid') || u.searchParams.get('fbid')
    let id: string | null = null
    let aspectRatio: SocialVideoAspectRatio = '16:9'

    if (queryVideoId && /^\d{5,30}$/.test(queryVideoId)) {
      id = queryVideoId
    } else if (storyId && /^\d{5,30}$/.test(storyId)) {
      // Meta's video oEmbed accepts public post permalinks as well as video URLs.
      id = storyId
    } else if (first === 'share' && ['v', 'r', 'p'].includes(second) && segments[2] && /^[A-Za-z0-9_-]{3,100}$/.test(segments[2])) {
      // A share token is not a video ID. Pass the untouched permalink to Meta
      // oEmbed, which can resolve public share links without guessing an ID.
      id = segments[2]
      aspectRatio = second === 'r' ? '9:16' : 'auto'
    } else if (first === 'reel' && segments[1] && /^[A-Za-z0-9_-]{3,100}$/.test(segments[1])) {
      id = segments[1]
      aspectRatio = '9:16'
    } else if (first === 'videos' && segments[1] && /^[A-Za-z0-9_-]{5,30}$/.test(segments[1])) {
      id = segments[1]
    } else if (segments.length >= 3 && second === 'videos' && /^[A-Za-z0-9_-]{5,30}$/.test(segments[2])) {
      id = segments[2]
    } else if (first === 'watch' && queryVideoId && /^\d{5,30}$/.test(queryVideoId)) {
      id = queryVideoId
    } else if (first === 'video.php' && queryVideoId && /^\d{5,30}$/.test(queryVideoId)) {
      id = queryVideoId
    } else if (host === 'fb.watch' && segments[0]) {
      id = segments[0]
      aspectRatio = 'auto'
    } else if ((first === 'story.php' || first === 'permalink.php') && storyId) {
      id = storyId
    } else {
      // Other public post permalinks (e.g. /groups/<id>/posts/<id>) are valid
      // Meta oEmbed inputs even when they do not expose a standalone video ID.
      const postsIndex = segments.findIndex((part) => part.toLowerCase() === 'posts')
      const videosIndex = segments.findIndex((part) => part.toLowerCase() === 'videos')
      const candidate = postsIndex >= 0 ? segments[postsIndex + 1]
        : videosIndex >= 0 ? segments[videosIndex + 1]
          : segments[segments.length - 1]
      if (candidate && /^[A-Za-z0-9_-]{3,100}$/.test(candidate)) id = candidate
    }

    // Always generate a same-site-controlled official Meta player URL for a
    // Facebook link. For share/story permalinks, the server-side oEmbed route
    // resolves the canonical public URL before the iframe is mounted.
    if (id) {
      const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(rawUrl)}&show_text=false&width=1280`
      return { provider: 'facebook', platformName: 'Facebook', mode: 'iframe', url: rawUrl, embedUrl, videoId: id, aspectRatio }
    }
    return externalVideo(u, 'Facebook')
  }

  // Instagram public posts/reels. Private/restricted posts remain provider-side.
  if (host === 'instagram.com' || host === 'instagr.am') {
    const kind = ['p', 'reel', 'tv'].includes(first) ? first : null
    const code = kind ? segments[1] : null
    if (kind && code && /^[A-Za-z0-9_-]{5,30}$/.test(code)) {
      const aspectRatio: SocialVideoAspectRatio = kind === 'reel' ? '9:16' : 'auto'
      return { provider: 'instagram', platformName: 'Instagram', mode: 'iframe', url: rawUrl, embedUrl: `https://www.instagram.com/${kind}/${code}/embed`, videoId: code, aspectRatio }
    }
    return externalVideo(u, 'Instagram')
  }

  // Vimeo public videos, including unlisted links with their privacy hash.
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = host === 'player.vimeo.com'
      ? (first === 'video' ? segments[1] : null)
      : segments.find((part) => /^\d{4,12}$/.test(part)) || null
    if (id && /^\d{4,12}$/.test(id)) {
      const hash = u.searchParams.get('h') || segments.find((part) => /^[A-Za-z0-9]{6,20}$/.test(part) && part !== id)
      const embed = new URL(`https://player.vimeo.com/video/${id}`)
      if (hash) embed.searchParams.set('h', hash)
      embed.searchParams.set('dnt', '1')
      return { provider: 'vimeo', platformName: 'Vimeo', mode: 'iframe', url: rawUrl, embedUrl: embed.toString(), videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Vimeo')
  }

  // TikTok's current Embed Player (not the deprecated legacy embed snippet).
  if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    const idIndex = segments.findIndex((part) => part.toLowerCase() === 'video')
    const id = idIndex >= 0 ? segments[idIndex + 1] : null
    if (id && /^\d{10,25}$/.test(id)) {
      const embed = new URL(`https://www.tiktok.com/player/v1/${id}`)
      embed.searchParams.set('controls', '1')
      embed.searchParams.set('description', '1')
      embed.searchParams.set('music_info', '1')
      return { provider: 'tiktok', platformName: 'TikTok', mode: 'iframe', url: rawUrl, embedUrl: embed.toString(), videoId: id, aspectRatio: '9:16' }
    }
    if ((host === 'vm.tiktok.com' || host === 'vt.tiktok.com') && segments[0]) {
      return { provider: 'tiktok', platformName: 'TikTok', mode: 'iframe', url: rawUrl, embedUrl: '', videoId: segments[0], aspectRatio: '9:16' }
    }
    return externalVideo(u, 'TikTok')
  }

  // X / Twitter public posts. The official tweet iframe renders video media
  // where the post author/provider allows embedding.
  if (host === 'x.com' || host === 'twitter.com') {
    const statusIndex = segments.findIndex((part) => part.toLowerCase() === 'status' || part.toLowerCase() === 'statuses')
    const id = statusIndex >= 0 ? segments[statusIndex + 1] : null
    if (id && /^\d{5,30}$/.test(id)) {
      return { provider: 'external', platformName: 'X / Twitter', mode: 'iframe', url: rawUrl, embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true&theme=dark`, videoId: id, aspectRatio: 'auto' }
    }
    return externalVideo(u, 'X / Twitter')
  }

  // Reddit video posts. The official redditmedia embed includes the post's
  // native player when the post is public and embedding is enabled.
  if (host === 'reddit.com' || host === 'redd.it') {
    const rIndex = segments.findIndex((part) => part.toLowerCase() === 'r')
    const cIndex = segments.findIndex((part) => part.toLowerCase() === 'comments')
    const subreddit = rIndex >= 0 ? segments[rIndex + 1] : null
    const id = cIndex >= 0 ? segments[cIndex + 1] : (host === 'redd.it' ? segments[0] : null)
    if (id && /^([A-Za-z0-9]{5,12})$/.test(id) && subreddit && /^[A-Za-z0-9_]{2,30}$/.test(subreddit)) {
      const slug = segments[cIndex + 2] || ''
      const embedUrl = `https://www.redditmedia.com/r/${encodeURIComponent(subreddit)}/comments/${encodeURIComponent(id)}/${encodeURIComponent(slug)}?ref_source=embed&ref=share&embed=true&theme=dark`
      return { provider: 'external', platformName: 'Reddit', mode: 'iframe', url: rawUrl, embedUrl, videoId: id, aspectRatio: 'auto' }
    }
    return externalVideo(u, 'Reddit')
  }

  // Rumble public video pages expose a stable embed ID in /v<id>-slug URLs.
  if (host === 'rumble.com') {
    const match = /^v([A-Za-z0-9_-]{4,40})/.exec(first)
    if (match) {
      return { provider: 'external', platformName: 'Rumble', mode: 'iframe', url: rawUrl, embedUrl: `https://rumble.com/embed/${encodeURIComponent(match[1])}/`, videoId: match[1], aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Rumble')
  }

  // TED talks have a documented stable embed path.
  if (host === 'ted.com' || host === 'embed.ted.com') {
    const talkIndex = segments.findIndex((part) => part.toLowerCase() === 'talks')
    const slug = talkIndex >= 0 ? segments[talkIndex + 1] : null
    if (slug && /^[A-Za-z0-9_-]{3,120}$/.test(slug)) {
      return { provider: 'external', platformName: 'TED', mode: 'iframe', url: rawUrl, embedUrl: `https://embed.ted.com/talks/${encodeURIComponent(slug)}`, videoId: slug, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'TED')
  }

  // Twitch requires the viewing hostname in the mandatory `parent` parameter.
  if (host === 'twitch.tv' || host === 'clips.twitch.tv') {
    if (host === 'clips.twitch.tv' && segments[0]) {
      const id = segments[0]
      return { provider: 'twitch', platformName: 'Twitch', mode: 'iframe', url: rawUrl, embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(id)}&parent=__MUX_PARENT__`, videoId: id, aspectRatio: '16:9' }
    }
    if (first === 'videos' && segments[1] && /^\d+$/.test(segments[1])) {
      const id = segments[1]
      return { provider: 'twitch', platformName: 'Twitch', mode: 'iframe', url: rawUrl, embedUrl: `https://player.twitch.tv/?video=v${id}&parent=__MUX_PARENT__`, videoId: id, aspectRatio: '16:9' }
    }
    if (first === 'clip' && segments[1]) {
      const id = segments[1]
      return { provider: 'twitch', platformName: 'Twitch', mode: 'iframe', url: rawUrl, embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(id)}&parent=__MUX_PARENT__`, videoId: id, aspectRatio: '16:9' }
    }
    if (segments[0] && /^[A-Za-z0-9_]{2,30}$/.test(segments[0])) {
      const channel = segments[0]
      return { provider: 'twitch', platformName: 'Twitch', mode: 'iframe', url: rawUrl, embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(channel)}&parent=__MUX_PARENT__`, videoId: channel, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Twitch')
  }

  // KICK player embeds are channel-based.
  if (host === 'kick.com') {
    const channel = segments[0]
    if (channel && /^[A-Za-z0-9_]{2,30}$/.test(channel) && !['video', 'categories', 'category', 'clips'].includes(channel.toLowerCase())) {
      return { provider: 'kick', platformName: 'KICK', mode: 'iframe', url: rawUrl, embedUrl: `https://player.kick.com/${encodeURIComponent(channel)}`, videoId: channel, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'KICK')
  }

  // Loom public share URLs.
  if (host === 'loom.com') {
    const id = (first === 'share' || first === 'embed') ? segments[1] : null
    if (id && /^[A-Za-z0-9]{16,40}$/.test(id)) {
      return { provider: 'loom', platformName: 'Loom', mode: 'iframe', url: rawUrl, embedUrl: `https://www.loom.com/embed/${id}`, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Loom')
  }

  // Wistia supports public /medias and documented fallback iframe URLs.
  if (hostMatches(host, 'wistia.com') || hostMatches(host, 'wistia.net') || hostMatches(host, 'wi.st')) {
    const id = (first === 'medias' || first === 'embed') ? (first === 'embed' && second === 'iframe' ? segments[2] : segments[1]) : null
    if (id && /^[A-Za-z0-9]{5,20}$/.test(id)) {
      return { provider: 'wistia', platformName: 'Wistia', mode: 'iframe', url: rawUrl, embedUrl: `https://fast.wistia.net/embed/iframe/${id}?videoFoam=true`, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Wistia')
  }

  // Streamable's public page and /e/ player URLs share the same video ID.
  if (host === 'streamable.com') {
    const id = first === 'e' ? segments[1] : segments[0]
    if (id && /^[A-Za-z0-9]{4,20}$/.test(id)) {
      return { provider: 'streamable', platformName: 'Streamable', mode: 'iframe', url: rawUrl, embedUrl: `https://streamable.com/e/${id}`, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Streamable')
  }

  // Bilibili public video IDs. Bilibili's English site prefixes the usual
  // route with /en (for example /en/video/BV...); do not assume `video` is
  // always the first path segment. Use the official external player URL.
  if (host === 'bilibili.com') {
    const videoPathIndex = segments.findIndex((part) => part.toLowerCase() === 'video')
    const id = videoPathIndex >= 0 ? segments[videoPathIndex + 1] : null
    if (id && /^(BV[A-Za-z0-9]{8,}|av\d{3,})$/i.test(id)) {
      const embed = new URL('https://player.bilibili.com/player.html')
      if (/^BV/i.test(id)) embed.searchParams.set('bvid', id)
      else embed.searchParams.set('aid', id.slice(2))
      embed.searchParams.set('page', '1')
      embed.searchParams.set('autoplay', '0')
      embed.searchParams.set('danmaku', '0')
      return { provider: 'bilibili', platformName: 'Bilibili', mode: 'iframe', url: rawUrl, embedUrl: embed.toString(), videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Bilibili')
  }

  // Rutube video embeds.
  if (host === 'rutube.ru') {
    const id = first === 'video' ? segments[1] : null
    if (id && /^[A-Fa-f0-9-]{20,40}$/.test(id)) {
      return { provider: 'rutube', platformName: 'Rutube', mode: 'iframe', url: rawUrl, embedUrl: `https://rutube.ru/play/embed/${id}`, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Rutube')
  }

  // Pinterest's official pin embed widget also displays video Pins.
  if (host === 'pinterest.com' || host === 'pin.it') {
    const id = first === 'pin' ? segments[1] : null
    if (id && /^\d{5,30}$/.test(id)) {
      return { provider: 'pinterest', platformName: 'Pinterest', mode: 'iframe', url: rawUrl, embedUrl: `https://assets.pinterest.com/ext/embed.html?id=${id}`, videoId: id, aspectRatio: 'auto' }
    }
    return externalVideo(u, 'Pinterest')
  }

  // Google Drive public/shared video files.
  if (host === 'drive.google.com') {
    const match = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/)
    const id = match?.[1] || u.searchParams.get('id')
    if (id && /^[A-Za-z0-9_-]{10,}$/.test(id)) {
      return { provider: 'googledrive', platformName: 'Google Drive', mode: 'iframe', url: rawUrl, embedUrl: `https://drive.google.com/file/d/${id}/preview`, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Google Drive')
  }

  // Internet Archive files can be embedded by identifier.
  if (host === 'archive.org') {
    const id = first === 'details' || first === 'embed' ? segments[1] : null
    if (id && /^[A-Za-z0-9._-]{3,100}$/.test(id)) {
      return { provider: 'archive', platformName: 'Internet Archive', mode: 'iframe', url: rawUrl, embedUrl: `https://archive.org/embed/${encodeURIComponent(id)}`, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Internet Archive')
  }

  // Direct provider embed URLs for Muxamil-supported streaming backends.
  if (host === 'iframe.mediadelivery.net') {
    const id = first === 'embed' ? segments[2] : null
    if (id && segments[1]) {
      return { provider: 'external', platformName: 'Bunny Stream', mode: 'iframe', url: rawUrl, embedUrl: rawUrl, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Bunny Stream')
  }
  if (host.endsWith('.cloudflarestream.com') || host === 'cloudflarestream.com') {
    const id = segments[0]
    if (id && segments[1] === 'iframe') {
      return { provider: 'external', platformName: 'Cloudflare Stream', mode: 'iframe', url: rawUrl, embedUrl: rawUrl, videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Cloudflare Stream')
  }

  // Dailymotion retired the old generic /embed URL in 2026. Its current
  // geo player requires a Player ID; inline only when the owner configured it.
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const id = first === 'video' ? segments[1] : segments[0]
    const playerId = (process.env.NEXT_PUBLIC_DAILYMOTION_PLAYER_ID || '').trim()
    if (id && /^[A-Za-z0-9]{4,24}$/.test(id) && playerId && /^[A-Za-z0-9_-]{3,100}$/.test(playerId)) {
      const embed = new URL(`https://geo.dailymotion.com/player/${playerId}.html`)
      embed.searchParams.set('video', id)
      return { provider: 'dailymotion', platformName: 'Dailymotion', mode: 'iframe', url: rawUrl, embedUrl: embed.toString(), videoId: id, aspectRatio: '16:9' }
    }
    return externalVideo(u, 'Dailymotion')
  }

  const platformName = platformForHost(host)
  if (platformName) return externalVideo(u, platformName)

  return null
}

/** Labels and tints are kept separate from provider parsing for legacy rows. */
export const SOCIAL_VIDEO_LABELS: Record<string, string> = {
  youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', vimeo: 'Vimeo',
  tiktok: 'TikTok', dailymotion: 'Dailymotion', twitch: 'Twitch', kick: 'KICK',
  loom: 'Loom', wistia: 'Wistia', streamable: 'Streamable', bilibili: 'Bilibili',
  rutube: 'Rutube', pinterest: 'Pinterest', googledrive: 'Google Drive', archive: 'Internet Archive',
  direct: 'Direct video', external: 'Video platform',
}

export const SOCIAL_VIDEO_TINT: Record<string, string> = {
  youtube: 'text-red-600 dark:text-red-400', facebook: 'text-blue-600 dark:text-blue-400',
  instagram: 'text-pink-600 dark:text-pink-400', vimeo: 'text-sky-600 dark:text-sky-400',
  tiktok: 'text-cyan-600 dark:text-cyan-400', dailymotion: 'text-blue-600 dark:text-blue-400',
  twitch: 'text-violet-600 dark:text-violet-400', kick: 'text-green-600 dark:text-green-400',
  loom: 'text-violet-600 dark:text-violet-400', wistia: 'text-orange-600 dark:text-orange-400',
  streamable: 'text-sky-600 dark:text-sky-400', bilibili: 'text-sky-600 dark:text-sky-400',
  rutube: 'text-red-600 dark:text-red-400', pinterest: 'text-red-600 dark:text-red-400',
  googledrive: 'text-emerald-600 dark:text-emerald-400', archive: 'text-orange-600 dark:text-orange-400',
  direct: 'text-emerald-600 dark:text-emerald-400', external: 'text-violet-600 dark:text-violet-400',
}

export function getSocialVideoLabel(provider: string, platformName?: string): string {
  return platformName || SOCIAL_VIDEO_LABELS[provider] || 'Video platform'
}

export function getSocialVideoTint(provider: string): string {
  return SOCIAL_VIDEO_TINT[provider] || 'text-violet-600 dark:text-violet-400'
}
