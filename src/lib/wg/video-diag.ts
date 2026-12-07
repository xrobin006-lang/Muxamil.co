// SERVER-ONLY video metadata detection & link diagnostics (aspect ratio +
// embeddability). Imported exclusively by admin API routes — never from
// client components. Uses Node APIs (DNS resolution) and performs network
// fetches; see src/lib/wg/video.ts for the pure client-safe parser.
import { parseVideoUrl } from "@/lib/wg/video";

// ---------------------------------------------------------------------------
// SERVER-SIDE video metadata detection (aspect ratio + embeddability).
// ----------------------------------------------------------------------------

/** Lightweight SSRF guard for admin-supplied fetch targets. */
function isProbablyPrivateHost(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host === "::1" || host === "[::1]") return true;
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
    const m172 = /^172\.(\d+)\./.exec(host);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
    if (host === "metadata.google.internal" || host.endsWith(".internal")) return true;
    return false;
  } catch {
    return true;
  }
}

/** True when the IP literal itself is private / link-local / loopback. */
function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip === "::" || ip === "0.0.0.0") return true;
  if (/^f[cd]/i.test(ip)) return true; // IPv6 unique-local
  if (/^fe[89ab]/i.test(ip)) return true; // IPv6 link-local
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return true; // unparseable → treat as private (fail closed)
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

let dnsLookup: ((host: string) => Promise<{ address: string }[]>) | null = null;
function getDnsLookup() {
  // Lazy import keeps this module client-bundle safe (parseVideoUrl etc. are
  // shared with the player); the DNS check itself only runs server-side from
  // the admin-only diagnostics path.
  if (!dnsLookup) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const dns = require("node:dns/promises") as typeof import("node:dns/promises");
    dnsLookup = (host: string) =>
      dns.lookup(host, { all: true, verbatim: true }).then((addrs) =>
        addrs.map((a) => ({ address: a.address })),
      );
  }
  return dnsLookup;
}

/**
 * Resolve the hostname and fail closed when ANY resolved address is private.
 * A public hostname that points at an internal IP (DNS-rebinding-style SSRF)
 * is rejected. Resolution failure also fails closed — unknown is not safe.
 */
async function hostResolvesToPrivate(rawUrl: string): Promise<boolean> {
  try {
    const host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, "");
    const addrs = await getDnsLookup()(host);
    if (addrs.length === 0) return true;
    return addrs.some((a) => isPrivateIp(a.address));
  } catch {
    return true;
  }
}

/**
 * HEAD-request check for direct-file links: a text/html response means the
 * "video URL" is actually a web page and can never play in a <video> tag.
 * Unknown responses (405, timeouts, blocked hosts) never block the save.
 *
 * SSRF hardening: the hostname is DNS-resolved and every resolved address
 * must be public, and redirects are NOT followed (a public URL 302-ing to an
 * internal target can no longer drag the fetch there).
 */
async function externalFileDiagnostic(
  raw: string,
  timeoutMs: number,
): Promise<{ error: string | null; warning: string | null }> {
  const parsed = parseVideoUrl(raw ?? "");
  if (!parsed || parsed.kind !== "external") return { error: null, warning: null };
  if (isProbablyPrivateHost(parsed.url)) return { error: null, warning: null };
  if (await hostResolvesToPrivate(parsed.url)) {
    return { error: null, warning: "This link's server address could not be verified — its metadata was not fetched." };
  }
  const res = await fetchWithTimeout(parsed.url, timeoutMs, { redirect: "manual" });
  if (!res) return { error: null, warning: null };
  if (res.status === 405 || res.status === 501) return { error: null, warning: null }; // HEAD unsupported — unknown
  if (res.status >= 300 && res.status < 400) {
    // Redirect — not followed (SSRF hardening). Treat as unverified.
    return { error: null, warning: "This link redirects to another address — its metadata was not fetched." };
  }
  const type = (res.headers.get("content-type") ?? "").toLowerCase().split(";")[0].trim();
  if (type.startsWith("text/html")) {
    return {
      error:
        "This link opens a web page, not a video file — it cannot play in the tutorial player. Use a direct video file link (MP4/WebM/MOV), a YouTube link, or a Vimeo link.",
      warning: null,
    };
  }
  if (type.startsWith("image/") || type === "application/json" || type.startsWith("text/")) {
    return {
      error: `This link points to "${type || "non-video"}" content, not a video file. Use a direct video file link (MP4/WebM/MOV), a YouTube link, or a Vimeo link.`,
      warning: null,
    };
  }
  // video/*, application/octet-stream, empty, or anything else — plausible file.
  return { error: null, warning: null };
}

// Detection chain for YouTube, in authority order:
//   1. "Original aspect ratio" thumbnail on YouTube's image CDN
//      (i.ytimg.com/vi/<ID>/oar2.jpg) — the same image YouTube's own player
//      uses to lay out non-16:9 videos. Its pixel dimensions EQUAL the
//      video's true aspect ratio (verified: 320x240 for 4:3, 1280x720 for
//      16:9, 1080x1080 for square, 576x1280 / 1080x1920 for vertical).
//      Keyless, no HTML scraping — a CDN image header is read.
//   2. Official YouTube Data API v3 when YOUTUBE_API_KEY is configured —
//      supplies title, channel and the authoritative status.embeddable flag,
//      plus thumbnail dimensions when the oar probe is unavailable.
//   3. YouTube oEmbed (official public endpoint, keyless) — confirms the
//      video exists and is embeddable, provides title/author, and returns
//      proportional (bucketed 16:9 / 4:3 / 9:16) dimensions.
//   4. Fallback heuristics (metadata unavailable): a /shorts/ URL renders
//      9:16; anything else renders 16:9. The admin can ALWAYS override the
//      ratio manually from the tutorial editor.
// Vimeo uses its oEmbed endpoint, which returns true pixel dimensions.
// Results are cached in memory so repeated admin saves and previews do not
// re-fetch. No API key or secret is ever exposed to frontend code — all
// detection runs inside admin-only API routes.

/** Fetch helper with timeout; null on network error / timeout. `opts.redirect`
 *  defaults to "follow" (trusted provider endpoints); the SSRF-guarded
 *  external-file diagnostic passes "manual" so redirects are never followed. */
async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  opts: { redirect?: RequestRedirect } = {},
): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, cache: "no-store", redirect: opts.redirect ?? "follow" });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Read pixel dimensions from a JPEG / WebP binary header. Pure function. */
export function imageHeaderDims(buf: Uint8Array): { w: number; h: number } | null {
  // JPEG: FF D8, then scan segment markers for SOF0..SOF3.
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
        return { h: (buf[i + 5] << 8) | buf[i + 6], w: (buf[i + 7] << 8) | buf[i + 8] };
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
        i += 2;
        continue;
      }
      const len = (buf[i + 2] << 8) | buf[i + 3];
      if (len < 2) return null;
      i += 2 + len;
    }
    return null;
  }
  // WebP: "RIFF"...."WEBP" followed by a VP8X / VP8 / VP8L chunk.
  if (buf.length > 30 && buf[0] === 0x52 && buf[8] === 0x57) {
    const four = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
    if (four === "VP8X") {
      return {
        w: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        h: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
      };
    }
    if (four === "VP8 " && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      return { w: (buf[26] | (buf[27] << 8)) & 0x3fff, h: (buf[28] | (buf[29] << 8)) & 0x3fff };
    }
    if (four === "VP8L" && buf[21] === 0x2f && (buf[22] & 0xc0) === 0x80) {
      const w = 1 + (((buf[22] & 0x3f) << 8) | buf[21]);
      const h = 1 + (((buf[24] & 0xf) << 10) | (buf[23] << 2) | ((buf[22] & 0xc0) >> 6));
      return { w, h };
    }
  }
  return null;
}

/** Where the detected dimensions came from (shown to the admin). */
export type DetectionSource = "" | "youtube_thumbnail" | "youtube_data_api" | "youtube_oembed" | "vimeo_oembed";

export const DETECTION_SOURCE_LABELS: Record<DetectionSource, string> = {
  "": "Metadata unavailable — using fallback",
  youtube_thumbnail: "YouTube original-aspect thumbnail (exact pixel ratio)",
  youtube_data_api: "YouTube Data API v3",
  youtube_oembed: "YouTube oEmbed metadata",
  vimeo_oembed: "Vimeo oEmbed metadata",
};

export interface VideoMeta {
  provider: "youtube" | "vimeo";
  videoId: string;
  /** True pixel dimensions; 0x0 = unavailable (fallback heuristics apply). */
  width: number;
  height: number;
  source: DetectionSource;
  title: string;
  author: string;
  /** true/false from the provider; null = unknown (never guessed). */
  embeddable: boolean | null;
  /** Plain-language explanation of how the ratio was resolved. */
  note: string;
}

// ---- In-memory cache (single-instance guard, same policy as rate-limit.ts) ----
const META_CACHE_TTL_MS = 5 * 60_000;
const META_CACHE_MAX = 300;
const metaCache = new Map<string, { expires: number; meta: VideoMeta }>();

function cacheGet(key: string): VideoMeta | null {
  const hit = metaCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.meta;
  if (hit) metaCache.delete(key);
  return null;
}

function cacheSet(key: string, meta: VideoMeta): void {
  metaCache.set(key, { expires: Date.now() + META_CACHE_TTL_MS, meta });
  if (metaCache.size > META_CACHE_MAX) {
    // Drop the oldest entry (Map preserves insertion order).
    const oldest = metaCache.keys().next().value;
    if (oldest !== undefined) metaCache.delete(oldest);
  }
}

interface YouTubeDataApiResponse {
  items?: Array<{
    snippet?: {
      title?: string;
      channelTitle?: string;
      thumbnails?: Record<string, { url?: string; width?: number; height?: number }>;
    };
    status?: { embeddable?: boolean };
  }>;
}

/** YouTube Data API v3 lookup — used when YOUTUBE_API_KEY is configured. */
async function fetchYouTubeDataApi(videoId: string, timeoutMs: number): Promise<YouTubeDataApiResponse | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;
  const res = await fetchWithTimeout(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(key)}`,
    timeoutMs,
  );
  if (!res || !res.ok) return null; // quota / auth / network — fall through silently
  try {
    return (await res.json()) as YouTubeDataApiResponse;
  } catch {
    return null;
  }
}

/** Largest Data API thumbnail that carries real dimensions. */
function dataApiThumbDims(thumbs: Record<string, { width?: number; height?: number }>): { w: number; h: number } | null {
  for (const name of ["maxres", "standard", "high", "medium", "default"]) {
    const t = thumbs[name];
    if (t && (t.width ?? 0) > 0 && (t.height ?? 0) > 0) return { w: t.width as number, h: t.height as number };
  }
  return null;
}

/** oar2 "original aspect ratio" thumbnail probe — the true pixel ratio. */
async function probeYouTubeOriginalAspect(
  videoId: string,
  timeoutMs: number,
): Promise<{ w: number; h: number } | null> {
  const res = await fetchWithTimeout(`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/oar2.jpg`, timeoutMs);
  if (!res || !res.ok) return null;
  try {
    const buf = new Uint8Array(await res.arrayBuffer());
    const dims = imageHeaderDims(buf);
    // YouTube serves a 120x90 placeholder when the original-aspect thumb is
    // unavailable — anything at or below that size is not real metadata.
    if (!dims || (dims.w <= 120 && dims.h <= 90)) return null;
    return dims;
  } catch {
    return null;
  }
}

async function detectYouTube(videoId: string, timeoutMs: number): Promise<VideoMeta> {
  const meta: VideoMeta = {
    provider: "youtube",
    videoId,
    width: 0,
    height: 0,
    source: "",
    title: "",
    author: "",
    embeddable: null,
    note: "",
  };

  // 1) oEmbed — existence, embeddability, title/author (+ bucketed dims).
  const oeRes = await fetchWithTimeout(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
    timeoutMs,
  );
  if (oeRes && oeRes.ok) {
    meta.embeddable = true;
    try {
      const oe = (await oeRes.json()) as { title?: string; author_name?: string; width?: number; height?: number };
      meta.title = oe.title ?? "";
      meta.author = oe.author_name ?? "";
      if ((oe.width ?? 0) > 0 && (oe.height ?? 0) > 0) {
        meta.width = oe.width as number;
        meta.height = oe.height as number;
        meta.source = "youtube_oembed";
      }
    } catch {
      /* keep defaults */
    }
  } else if (oeRes && oeRes.status >= 400 && oeRes.status < 500) {
    // 400 = no such video, 401/403/404 = unavailable or embedding disabled.
    meta.embeddable = false;
    meta.note = `YouTube reports this video is unavailable or does not allow embedding (status ${oeRes.status}).`;
    return meta; // No point probing further.
  }

  // 2) + 3) True pixel dimensions: oar probe, enriched by the Data API when
  // configured. The oar thumbnail is authoritative for the ratio (verified
  // exact); the Data API also supplies the official embeddable flag.
  const [oar, api] = await Promise.all([
    probeYouTubeOriginalAspect(videoId, timeoutMs),
    fetchYouTubeDataApi(videoId, timeoutMs),
  ]);
  if (oar) {
    meta.width = oar.w;
    meta.height = oar.h;
    meta.source = "youtube_thumbnail";
  }
  if (api && api.items && api.items.length > 0) {
    const item = api.items[0];
    if (item.snippet?.title) meta.title = item.snippet.title;
    if (item.snippet?.channelTitle) meta.author = item.snippet.channelTitle;
    if (typeof item.status?.embeddable === "boolean") meta.embeddable = item.status.embeddable;
    if (!oar && !meta.width) {
      const dims = item.snippet?.thumbnails ? dataApiThumbDims(item.snippet.thumbnails) : null;
      if (dims) {
        meta.width = dims.w;
        meta.height = dims.h;
        meta.source = "youtube_data_api";
      }
    }
  }

  if (meta.width > 0 && meta.height > 0) {
    meta.note = "";
  } else {
    meta.note =
      meta.note ||
      "Exact aspect-ratio metadata is unavailable for this video — the player will use the standard fallback (9:16 for Shorts links, 16:9 otherwise). You can set the ratio manually below.";
  }
  return meta;
}

async function detectVimeo(videoId: string, timeoutMs: number): Promise<VideoMeta> {
  const meta: VideoMeta = {
    provider: "vimeo",
    videoId,
    width: 0,
    height: 0,
    source: "",
    title: "",
    author: "",
    embeddable: null,
    note: "",
  };
  const res = await fetchWithTimeout(
    `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${videoId}`)}`,
    timeoutMs,
  );
  if (res && res.ok) {
    meta.embeddable = true;
    try {
      const oe = (await res.json()) as { title?: string; author_name?: string; width?: number; height?: number };
      meta.title = oe.title ?? "";
      meta.author = oe.author_name ?? "";
      if ((oe.width ?? 0) > 0 && (oe.height ?? 0) > 0) {
        meta.width = oe.width as number;
        meta.height = oe.height as number;
        meta.source = "vimeo_oembed";
      }
    } catch {
      /* keep defaults */
    }
  } else if (res && res.status >= 400 && res.status < 500) {
    meta.embeddable = false;
    meta.note = `Vimeo reports this video is unavailable or embed-restricted (status ${res.status}).`;
  }
  if (meta.width === 0 && !meta.note) {
    meta.note = "Exact aspect-ratio metadata is unavailable — the player will use the standard 16:9 fallback. You can set the ratio manually below.";
  }
  return meta;
}

/**
 * Server-side metadata detection for a YouTube/Vimeo URL (admin-only).
 * Returns null for file/external/invalid references — direct files expose
 * their intrinsic ratio through the <video> element itself.
 */
export async function fetchVideoMeta(raw: string, timeoutMs = 6000): Promise<VideoMeta | null> {
  const parsed = parseVideoUrl(raw ?? "");
  if (!parsed || (parsed.kind !== "youtube" && parsed.kind !== "vimeo")) return null;
  const cacheKey = `${parsed.kind}:${parsed.videoId}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;
  const meta = parsed.kind === "youtube" ? await detectYouTube(parsed.videoId, timeoutMs) : await detectVimeo(parsed.videoId, timeoutMs);
  cacheSet(cacheKey, meta);
  return meta;
}

/**
 * Combined admin-save inspection for ANY supported video source — one network
 * pass that yields the detected aspect ratio AND the playability diagnostic.
 *   • embedWarning → save, but surface a toast to the admin (may not embed)
 *   • error        → reject the save (link definitely cannot play)
 * Neither is ever produced from an unknown network result.
 */
export async function inspectVideoLink(
  raw: string,
  timeoutMs = 6000,
): Promise<{ meta: VideoMeta | null; embedWarning: string | null; error: string | null }> {
  const parsed = parseVideoUrl(raw ?? "");
  if (!parsed) return { meta: null, embedWarning: null, error: null }; // format errors handled by videoUrlValidationError

  if (parsed.kind === "youtube" || parsed.kind === "vimeo") {
    const meta = await fetchVideoMeta(raw ?? "", timeoutMs);
    let embedWarning: string | null = null;
    if (meta?.embeddable === false) {
      embedWarning =
        meta.provider === "youtube"
          ? "YouTube reports this video is unavailable or does not allow embedding. Users will see an explanatory notice instead of the player — check the video's availability and embedding settings on YouTube."
          : "Vimeo reports this video is unavailable or embed-restricted. Users may not be able to watch it — check the video's privacy settings on Vimeo.";
    }
    return { meta, embedWarning, error: null };
  }
  return { meta: null, embedWarning: null, error: (await externalFileDiagnostic(raw ?? "", timeoutMs)).error };
}
