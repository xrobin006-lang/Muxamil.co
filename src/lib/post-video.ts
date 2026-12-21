import { KV, kvRead, kvWrite, kvDelete } from './feature-store'
import { parseSocialVideo, type SocialVideo } from './social-video'

/**
 * Post social-video embed persistence (spec Part 8).
 *
 * mux_posts has no video-link column and the live DB accepts no DDL, so the
 * embed rides the platform's KV convention: mux:post_video:<postId> holds
 * { provider, url, embedUrl, videoId, thumbnailUrl }. Validation happens
 * BEFORE storage via the strict provider allowlist in social-video.ts;
 * embedUrl is always generated server-side, never client-supplied.
 */

export type PostVideoLink = {
  provider: SocialVideo['provider']
  platformName?: string
  mode?: SocialVideo['mode']
  aspectRatio?: SocialVideo['aspectRatio']
  url: string
  embedUrl: string
  videoId: string
  thumbnailUrl: string | null
}

/** Validate + persist the video link for a post. null url clears it. */
export async function setPostVideoLink(
  postId: string,
  rawUrl: string | null,
  thumbnailUrl?: string | null
): Promise<PostVideoLink | null> {
  if (!rawUrl || !rawUrl.trim()) {
    await kvDelete(KV.postVideo(postId))
    return null
  }
  const parsed = parseSocialVideo(rawUrl)
  if (!parsed) throw new Error('Unsupported video link. Use a direct MP4/WebM/OGG file or a link from one of the 100+ supported video platforms.')
  const thumb = thumbnailUrl && /^https?:\/\//i.test(thumbnailUrl) ? thumbnailUrl.slice(0, 2000) : null
  const record: PostVideoLink = {
    provider: parsed.provider,
    platformName: parsed.platformName,
    mode: parsed.mode,
    aspectRatio: parsed.aspectRatio,
    url: parsed.url,
    embedUrl: parsed.embedUrl,
    videoId: parsed.videoId,
    thumbnailUrl: thumb,
  }
  await kvWrite(KV.postVideo(postId), record)
  return record
}

/** Read the video link of a post (null when none). */
export async function getPostVideoLink(postId: string): Promise<PostVideoLink | null> {
  return kvRead<PostVideoLink>(KV.postVideo(postId))
}

/** Remove the video link (post deletion cleanup). */
export async function clearPostVideoLink(postId: string): Promise<void> {
  await kvDelete(KV.postVideo(postId))
}
