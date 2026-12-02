// Shared video URL parsing & validation (server + client safe).
//
// Tutorial videos are stored as one of:
//   • a YouTube URL (watch / embed / shorts / live / youtu.be),
//   • a Vimeo URL (vimeo.com/ID, player.vimeo.com/video/ID, channels/groups),
//   • a direct http(s) video-file URL (MP4, WebM, MOV, …), or
//   • a private-storage token ("videos/…") from the admin upload flow.
// This module validates the format safely and derives the correct embed URL
// without ever trusting the raw string in an iframe src. The SAME parser is
// used by the client player and the admin validation so the two can never
// disagree about what a URL means (the exact bug that broke YouTube Shorts).
//
// IMPORTANT: this file is imported by CLIENT components (the tutorial player
// and the admin video editor) — it must stay free of Node-only APIs and any
// network calls. All server-side behavior (metadata detection, SSRF-guarded
// link diagnostics) lives in src/lib/wg/video-diag.ts (server-only).

export type ParsedVideo =
  | { kind: "youtube"; videoId: string; embedUrl: string; vertical: boolean }
  | { kind: "vimeo"; videoId: string; embedUrl: string }
  | { kind: "file"; token: string }
  | { kind: "external"; url: string; fileExt: string | null };

const YT_ID = /^[A-Za-z0-9_-]{6,}$/;
const VIMEO_ID = /^\d{6,12}$/;
const VIDEO_FILE_EXT = /\.(mp4|webm|mov|m4v|ogv|ogg|mkv)$/i;
const WEBPAGE_EXT = /\.(html?|php|aspx?|jsp|py|rb)(?:$|\/)/i;

/** Human labels for the admin UI (and diagnostics). */
export function videoSourceLabel(parsed: ParsedVideo): string {
  switch (parsed.kind) {
    case "youtube":
      return parsed.vertical ? "YouTube Shorts link (vertical video)" : "YouTube video (embedded player)";
    case "vimeo":
      return "Vimeo video (embedded player)";
    case "file":
      return "Uploaded video file (private storage)";
    case "external":
      return parsed.fileExt ? `Direct video file (${parsed.fileExt.toUpperCase()})` : "Direct video link (unverified file type)";
  }
}

/** Extract a YouTube video id from a URL object, or null when not YouTube. */
export function parseYouTubeId(u: URL): string | null {
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = u.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const path = u.pathname.replace(/\/+$/, "");
    if (path === "/watch") {
      id = u.searchParams.get("v");
    } else if (/^\/(embed|shorts|live|v)\//.test(path)) {
      id = path.split("/")[2] ?? null;
    }
  }
  return id && YT_ID.test(id) ? id : null;
}

/** True when the URL is a YouTube Shorts link (always a vertical 9:16 video). */
export function isYouTubeShorts(u: URL): boolean {
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  return (host === "youtube.com" || host === "youtube-nocookie.com") && /^\/shorts\//.test(u.pathname.replace(/\/+$/, "/"));
}

/** Parse a YouTube timestamp ("90", "1m30s", "1h2m3s") into seconds. */
function ytStartSeconds(u: URL): number | null {
  const t = (u.searchParams.get("t") ?? u.searchParams.get("start") ?? "").trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t) > 0 ? Number(t) : null;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  const secs = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return secs > 0 ? secs : null;
}

/** True when the string looks like it was *meant* to be a YouTube link. */
export function isLikelyYouTubeUrl(raw: string): boolean {
  return /(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(raw ?? "");
}

/** True when the string looks like it was *meant* to be a Vimeo link. */
export function isLikelyVimeoUrl(raw: string): boolean {
  return /(?:^|[./])vimeo\.com(?:$|\/)/i.test((raw ?? "").trim());
}

/** Extract the Vimeo video id (and privacy hash when present) from a URL. */
export function parseVimeoRef(u: URL): { id: string; hash: string | null } | null {
  const host = u.hostname.toLowerCase();
  if (host === "player.vimeo.com") {
    const m = /^\/video\/(\d{6,12})/.exec(u.pathname);
    if (m && VIMEO_ID.test(m[1])) return { id: m[1], hash: u.searchParams.get("h") };
    return null;
  }
  if (host !== "vimeo.com" && host !== "www.vimeo.com") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  // vimeo.com/<id>  ·  vimeo.com/<id>/<privacy-hash>
  if (VIMEO_ID.test(parts[0])) {
    const hash = parts.length >= 2 && /^[A-Za-z0-9]+$/.test(parts[1]) ? parts[1] : null;
    return { id: parts[0], hash };
  }
  // vimeo.com/channels/<name>/<id> · /groups/<name>/videos/<id> · /album/<n>/video/<id>
  const last = parts[parts.length - 1];
  if (parts.length >= 2 && VIMEO_ID.test(last)) return { id: last, hash: null };
  return null;
}

/**
 * Validate a tutorial video reference.
 * Returns null when the value is not usable (invalid URL / bad format).
 */
export function parseVideoUrl(raw: string): ParsedVideo | null {
  const url = (raw ?? "").trim();
  if (!url) return null;

  // Private-storage token from the admin upload flow.
  if (/^(videos|screenshots)\/[A-Za-z0-9/_-]+$/.test(url)) {
    return { kind: "file", token: url };
  }

  if (!/^https?:\/\//i.test(url)) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;

  // YouTube — including Shorts, which play in a vertical 9:16 embed.
  const yt = parseYouTubeId(u);
  if (yt) {
    const params = new URLSearchParams({ rel: "0", playsinline: "1" });
    const start = ytStartSeconds(u);
    if (start) params.set("start", String(start));
    return {
      kind: "youtube",
      videoId: yt,
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt}?${params.toString()}`,
      vertical: isYouTubeShorts(u),
    };
  }

  // Vimeo — privacy-enhanced player.vimeo.com embeds.
  const vimeo = parseVimeoRef(u);
  if (vimeo) {
    const params = new URLSearchParams({ dnt: "1" });
    if (vimeo.hash) params.set("h", vimeo.hash);
    return { kind: "vimeo", videoId: vimeo.id, embedUrl: `https://player.vimeo.com/video/${vimeo.id}?${params.toString()}` };
  }

  // Direct file (or unknown external URL — attempted as a file at play time).
  const fileExt = VIDEO_FILE_EXT.test(u.pathname) ? (u.pathname.match(VIDEO_FILE_EXT)?.[1] ?? null) : null;
  return { kind: "external", url, fileExt };
}

/**
 * Server/client guard for admin video forms: a friendlier error when a link
 * looks like YouTube/Vimeo but is malformed, otherwise generic URL validation.
 * Returns an error message string, or null when acceptable.
 */
export function videoUrlValidationError(raw: string): string | null {
  const url = (raw ?? "").trim();
  if (!url) return null; // empty is allowed — a step can be text-only
  if (parseVideoUrl(url)) {
    // Recognised — but reject obvious webpage extensions up front.
    try {
      if (WEBPAGE_EXT.test(new URL(url).pathname)) {
        return "This looks like a web page link, not a video. Use a direct video file (MP4/WebM/MOV), a YouTube link, or a Vimeo link.";
      }
    } catch {
      /* handled below */
    }
    return null;
  }
  if (isLikelyYouTubeUrl(url)) {
    return "This looks like a YouTube link, but the format is not recognized. Use a full watch, embed, shorts, or youtu.be link.";
  }
  if (isLikelyVimeoUrl(url)) {
    return "This looks like a Vimeo link, but the format is not recognized. Use a link like vimeo.com/123456789.";
  }
  return "Video URL must be a valid http(s) link — YouTube, Vimeo, a direct video file (MP4/WebM/MOV), or an uploaded video file.";
}

// ---------------------------------------------------------------------------
// Aspect-ratio utilities (shared by the admin panel and the tutorial player)
// ----------------------------------------------------------------------------
// Ratios are represented as a "W:H" string (e.g. "9:16") in persistence and a
// {w, h} pixel pair at runtime. Detected metadata stores the TRUE pixel
// dimensions (e.g. 576x1280) — the CSS layer uses those exact numbers so the
// player never stretches, squashes, or crops the video.

export interface Ratio {
  w: number;
  h: number;
}

/** Manually selectable aspect ratios in the admin panel ("auto" handled separately). */
export const MANUAL_ASPECT_RATIOS: Array<{ value: string; label: string }> = [
  { value: "auto", label: "Auto — detect from video (recommended)" },
  { value: "9:16", label: "9:16 — Vertical (Shorts)" },
  { value: "16:9", label: "16:9 — Widescreen" },
  { value: "1:1", label: "1:1 — Square" },
  { value: "4:5", label: "4:5 — Portrait" },
  { value: "4:3", label: "4:3 — Classic TV" },
  { value: "3:2", label: "3:2 — Photo" },
  { value: "5:4", label: "5:4" },
  { value: "21:9", label: "21:9 — Ultrawide" },
  { value: "2:1", label: "2:1" },
];

/** Validate an aspect-ratio setting ("auto" or a supported "W:H"). */
export function isValidAspectRatio(value: string): boolean {
  if (value === "auto") return true;
  return MANUAL_ASPECT_RATIOS.some((r) => r.value === value);
}

/** Parse "W:H" into {w, h}; null when malformed. */
export function parseAspectRatio(value: string): Ratio | null {
  const m = /^(\d+):(\d+)$/.exec((value ?? "").trim());
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (w < 1 || h < 1 || w > 100 || h > 100) return null;
  return { w, h };
}

const COMMON_RATIOS: Array<[number, number]> = [
  [9, 16], [9, 20], [4, 5], [1, 1], [5, 4], [4, 3], [3, 2], [16, 9], [21, 9], [2, 1],
];

function gcd(a: number, b: number): number {
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

/** Human label for pixel dimensions: snap to a common ratio when close,
 *  otherwise show the exact simplified fraction (576x1280 → "9:20"). */
export function ratioLabel(w: number, h: number): string {
  if (!(w > 0) || !(h > 0)) return "unknown";
  const r = w / h;
  for (const [cw, ch] of COMMON_RATIOS) {
    const cr = cw / ch;
    if (Math.abs(r - cr) / cr <= 0.03) return `${cw}:${ch}`;
  }
  const d = gcd(w, h);
  const sw = w / d;
  const sh = h / d;
  if (sw <= 40 && sh <= 40) return `${sw}:${sh}`;
  return r >= 1 ? `${r.toFixed(2)}:1` : `1:${(h / w).toFixed(2)}`;
}

/** Orientation bucket for layout decisions. */
export function orientationOf(w: number, h: number): "vertical" | "square" | "landscape" | "unknown" {
  if (!(w > 0) || !(h > 0)) return "unknown";
  const r = w / h;
  if (Math.abs(r - 1) <= 0.03) return "square";
  return r < 1 ? "vertical" : "landscape";
}
