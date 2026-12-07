import { NextRequest } from 'next/server'
import {
  BUCKETS,
  storageUpload,
  storagePublicUrl,
  storageSignedUrl,
  storagePathFor,
} from '@/lib/supabase'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser, requireAdmin } from '@/lib/auth'
import { rateLimit, clientKeyFrom } from '@/lib/rate-limit'

/**
 * POST /api/upload — the single multipart upload endpoint for member- and
 * admin-authored media. The category decides the destination bucket, the
 * storage path prefix (always under the CALLER's own id, so one member can
 * never write into another member's folder), the allowed file types and the
 * per-category size cap.
 *
 *   category        who                    bucket                    prefix                  types
 *   avatar          member (session)       mux-avatars (public)      profiles/{uid}/        JPEG/PNG/WebP ≤ 10 MB
 *   banner          member (session)       mux-banners (public)      profiles/{uid}/        JPEG/PNG/WebP ≤ 10 MB
 *   message-media   member (session)       mux-message-attachments   messages/{uid}/        image/video/audio/pdf ≤ 100 MB
 *                                         (PRIVATE)
 *   payment-proof   member (session)       mux-message-attachments   payment-proofs/{uid}/  JPEG/PNG/WebP ≤ 4 MB
 *                                         (PRIVATE)
 *   community-media member (session)      mux-post-images/-videos/  posts/{uid}/ (public)  image/video/audio/pdf
 *                                         -documents (public, by
 *                                         file kind)
 *   post-media      admin only             same as community-media    posts/{adminUid}/      image/video/audio/pdf
 *
 * Validation layers (mirroring the admin upload family):
 *   1. session (category-scoped: post-media requires an admin),
 *   2. per-user rate limit (30 uploads / 10 min),
 *   3. declared MIME must be in the category's allow-list,
 *   4. MAGIC-BYTE sniffing — the file's real signature must match the
 *      declared family, so a renamed .exe can never ride through,
 *   5. path is generated server-side via storagePathFor (no client-controlled
 *      path segments → no traversal, no collisions),
 *   6. everything lands under the caller's own prefix, which the send/submit
 *      routes re-verify before accepting the returned URL.
 *
 * Response (consumed by apiUpload() in src/lib/api-client.ts and the raw
 * multipart call sites): { url, path, fileName, mimeType, fileSize, fileType }
 * — url is a PUBLIC storage URL for public buckets, or a short-lived SIGNED
 * URL for the private message bucket (read paths re-mint fresh signed URLs
 * per fetch, so this one only needs to cover the immediate preview/send).
 */

// ---------------------------------------------------------------------------
// Limits & allow-lists
// ---------------------------------------------------------------------------

/** Hard route-level cap (per-category caps are checked after this one). */
const ABSOLUTE_MAX_BYTES = 100 * 1024 * 1024

// 10 MB images: aligned with the chat-window client gate (MAX_IMAGE_BYTES =
// 10 MB — the only image client gate in the app). 8–10 MB chat images
// previously passed the client check and were then rejected here. All image
// categories share this cap; the storage buckets default to 50 MB.
const IMAGE_MAX_BYTES = 10 * 1024 * 1024
const VIDEO_MAX_BYTES = 100 * 1024 * 1024
const AUDIO_MAX_BYTES = 50 * 1024 * 1024
const PDF_MAX_BYTES = 20 * 1024 * 1024
const PROOF_MAX_BYTES = 4 * 1024 * 1024

type MediaKind = 'image' | 'video' | 'audio' | 'pdf' | 'document'

/** Avatar / banner / payment-proof images (all sniffable formats). */
const STILL_IMAGE_MIME: Record<string, { ext: string; kind: MediaKind }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
}
const PROOF_IMAGE_MIME: Record<string, { ext: string; kind: MediaKind }> = STILL_IMAGE_MIME

/** Message media: images (incl. GIF), videos, audio (incl. voice notes), PDF. */
const MESSAGE_MEDIA: Record<string, { ext: string; kind: MediaKind }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'audio/mpeg': { ext: 'mp3', kind: 'audio' },
  'audio/mp3': { ext: 'mp3', kind: 'audio' },
  'audio/wav': { ext: 'wav', kind: 'audio' },
  'audio/ogg': { ext: 'ogg', kind: 'audio' },
  'audio/mp4': { ext: 'm4a', kind: 'audio' },
  'audio/x-m4a': { ext: 'm4a', kind: 'audio' },
  'audio/webm': { ext: 'weba', kind: 'audio' },
  'application/pdf': { ext: 'pdf', kind: 'pdf' },
}

/** Post media (community-media + admin post-media). Matches the admin post
 *  composer's accept list (images incl. GIF, videos, audio, PDF). */
const POST_MEDIA: Record<string, { ext: string; kind: MediaKind }> = MESSAGE_MEDIA

function capFor(mime: string): number {
  if (mime === 'application/pdf') return PDF_MAX_BYTES
  if (mime.startsWith('image/')) return IMAGE_MAX_BYTES
  if (mime.startsWith('video/')) return VIDEO_MAX_BYTES
  if (mime.startsWith('audio/')) return AUDIO_MAX_BYTES
  return PDF_MAX_BYTES
}

// ---------------------------------------------------------------------------
// Magic-byte sniffing — the declared MIME is never trusted on its own
// (same policy as the admin upload routes).
// ---------------------------------------------------------------------------

function sniffImage(buf: Buffer): string | null {
  if (buf.length < 12) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp'
  }
  if (buf.subarray(0, 3).toString('ascii') === 'GIF') return 'image/gif'
  return null
}

function sniffPdf(buf: Buffer): boolean {
  return buf.subarray(0, 5).toString('ascii') === '%PDF-'
}

/** ISO-BMFF container (mp4 video / m4a audio / mov). */
function sniffIsoBmff(buf: Buffer): boolean {
  if (buf.length < 12) return false
  return buf.subarray(4, 8).toString('ascii') === 'ftyp'
}

/** EBML container (webm video / weba audio). */
function sniffEbml(buf: Buffer): boolean {
  if (buf.length < 4) return false
  return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3
}

function sniffOgg(buf: Buffer): boolean {
  return buf.subarray(0, 4).toString('ascii') === 'OggS'
}

function sniffWav(buf: Buffer): boolean {
  return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE'
}

function sniffMp3(buf: Buffer): boolean {
  if (buf.length < 3) return false
  if (buf.subarray(0, 3).toString('ascii') === 'ID3') return true
  // MPEG audio frame sync: 11 set bits followed by a non-reserved layer.
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    const layerBits = (buf[1] >> 1) & 0x03
    return layerBits !== 0
  }
  return false
}

/** The buffer's real signature must belong to the declared MIME's family. */
function signatureMatches(mime: string, buf: Buffer): boolean {
  switch (mime) {
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp':
    case 'image/gif':
      return sniffImage(buf) === mime
    case 'application/pdf':
      return sniffPdf(buf)
    case 'video/mp4':
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'video/quicktime':
      return sniffIsoBmff(buf)
    case 'video/webm':
    case 'audio/webm':
      return sniffEbml(buf)
    case 'audio/ogg':
      return sniffOgg(buf)
    case 'audio/wav':
      return sniffWav(buf)
    case 'audio/mpeg':
    case 'audio/mp3':
      return sniffMp3(buf)
    default:
      return false
  }
}

// ---------------------------------------------------------------------------
// Category table
// ---------------------------------------------------------------------------

type CategoryRule = {
  /** 'admin' requires requireAdmin(); 'member' requires an active session. */
  auth: 'member' | 'admin'
  /** Where the object goes. 'post-buckets' picks by media kind. */
  destination: 'avatar' | 'banner' | 'message' | 'proof' | 'post-buckets'
  /** Server-generated prefix under the caller's own id. */
  prefix: (uid: string) => string
  /** Declared-MIME allow-list. */
  allowed: Record<string, { ext: string; kind: MediaKind }>
  /** Fixed byte cap (when set, overrides the family default). */
  maxBytes?: number
}

const CATEGORIES: Record<string, CategoryRule> = {
  avatar: {
    auth: 'member',
    destination: 'avatar',
    prefix: (uid) => `profiles/${uid}`,
    allowed: STILL_IMAGE_MIME,
    maxBytes: IMAGE_MAX_BYTES,
  },
  banner: {
    auth: 'member',
    destination: 'banner',
    prefix: (uid) => `profiles/${uid}`,
    allowed: STILL_IMAGE_MIME,
    maxBytes: IMAGE_MAX_BYTES,
  },
  'message-media': {
    auth: 'member',
    destination: 'message',
    prefix: (uid) => `messages/${uid}`,
    allowed: MESSAGE_MEDIA,
  },
  'payment-proof': {
    auth: 'member',
    destination: 'proof',
    prefix: (uid) => `payment-proofs/${uid}`,
    allowed: PROOF_IMAGE_MIME,
    maxBytes: PROOF_MAX_BYTES,
  },
  'community-media': {
    auth: 'member',
    destination: 'post-buckets',
    prefix: (uid) => `posts/${uid}`,
    allowed: POST_MEDIA,
  },
  'post-media': {
    auth: 'admin',
    destination: 'post-buckets',
    prefix: (uid) => `posts/${uid}`,
    allowed: POST_MEDIA,
  },
}

const UPLOAD_RATE_LIMIT = 30
const UPLOAD_RATE_WINDOW_MS = 10 * 60 * 1000

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  return guard(async () => {
    const form = await req.formData().catch(() => null)
    if (!form) return fail('Invalid upload request.')

    const category = form.get('category')
    const file = form.get('file')
    if (typeof category !== 'string' || !CATEGORIES[category]) {
      return fail('Unknown upload category.')
    }
    const rule = CATEGORIES[category]
    if (!(file instanceof File)) return fail('No file provided.')
    if (file.size === 0) return fail('The file is empty.')
    if (file.size > ABSOLUTE_MAX_BYTES) {
      return fail('Files must be 100MB or smaller.', 413)
    }

    // --- 1. Category-scoped authentication ---------------------------------
    const user = rule.auth === 'admin' ? await requireAdmin() : await getActiveUser()
    if (!user) return rule.auth === 'admin' ? errors.notFound() : errors.unauthorized()

    // --- 2. Per-user rate limit --------------------------------------------
    if (!rateLimit('upload', clientKeyFrom(req, user.id), UPLOAD_RATE_LIMIT, UPLOAD_RATE_WINDOW_MS)) {
      return fail('Too many uploads — please wait a few minutes and try again.', 429)
    }

    // --- 3. Declared MIME allow-list + size cap -----------------------------
    const declaredMime = file.type.toLowerCase().split(';')[0].trim()
    const entry = rule.allowed[declaredMime]
    if (!entry) {
      return fail('This file type is not supported here.')
    }
    const maxBytes = rule.maxBytes ?? capFor(declaredMime)
    if (file.size > maxBytes) {
      const mb = Math.round(maxBytes / (1024 * 1024))
      return fail(`This file is too large — the limit for this upload is ${mb}MB.`)
    }

    // --- 4. Magic-byte signature check --------------------------------------
    const buf = Buffer.from(await file.arrayBuffer())
    if (!signatureMatches(declaredMime, buf)) {
      return fail('This file type is not allowed here.')
    }

    // --- 5. Server-generated path under the caller's own prefix ------------
    const originalName = file.name.slice(0, 180)
    const baseName = /\.[a-z0-9]{1,8}$/i.test(originalName)
      ? originalName
      : `${originalName || 'file'}.${entry.ext}`
    const prefix = rule.prefix(user.id)
    const path = storagePathFor(prefix, baseName)

    // --- 6. Upload to the category's bucket ---------------------------------
    let bucket: string
    if (rule.destination === 'avatar') bucket = BUCKETS.avatar
    else if (rule.destination === 'banner') bucket = BUCKETS.banner
    else if (rule.destination === 'message' || rule.destination === 'proof') bucket = BUCKETS.message
    else {
      // Post-media family: pick the public bucket by kind (same trio the
      // post/community-post delete cascades clean up).
      if (entry.kind === 'video') bucket = BUCKETS.postVideo
      else if (declaredMime === 'application/pdf') bucket = BUCKETS.postDocument
      else bucket = BUCKETS.postImage
    }
    await storageUpload(bucket, path, buf, declaredMime)

    const isPrivateBucket = bucket === BUCKETS.message
    const url = isPrivateBucket ? await storageSignedUrl(bucket, path) : storagePublicUrl(bucket, path)

    return ok({
      url,
      path,
      fileName: file.name.slice(0, 200),
      mimeType: declaredMime,
      fileSize: file.size,
      fileType: entry.kind,
    })
  })
}
