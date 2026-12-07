// Private file storage on the project's Supabase Storage (private bucket).
// Uploads and downloads are always mediated by the server: files are written
// with the secret key and read back only through /api/files, which checks
// ownership/admin authorization and then redirects to a short-lived signed URL.

import { randomBytes } from "node:crypto";
import { ApiError } from "@/lib/wg/api";
import { sbObjectExists, sbUploadObject } from "@/lib/wg/supabase";

export type UploadKind = "screenshots" | "proofs" | "videos" | "branding" | "payment-methods" | "card-rates";

const RULES: Record<UploadKind, { mimes: string[]; exts: string[]; maxBytes: number; label: string }> = {
  screenshots: {
    mimes: ["image/png", "image/jpeg", "image/webp", "image/gif"],
    exts: ["png", "jpg", "jpeg", "webp", "gif"],
    maxBytes: 8 * 1024 * 1024,
    label: "screenshot",
  },
  proofs: {
    mimes: ["image/png", "image/jpeg", "image/webp", "image/gif"],
    exts: ["png", "jpg", "jpeg", "webp", "gif"],
    maxBytes: 8 * 1024 * 1024,
    label: "payment proof",
  },
  videos: {
    mimes: ["video/mp4", "video/webm", "video/quicktime"],
    exts: ["mp4", "webm", "mov"],
    // 50 MB — matches the wg-private storage bucket's file_size_limit
    // (52428800). The previous 120 MB app rule let a 50–120 MB upload pass
    // app validation and then fail at the bucket with a generic 502.
    maxBytes: 50 * 1024 * 1024,
    label: "video",
  },
  branding: {
    // Site logo, program banners and the optional homepage promo banner —
    // public display assets uploaded by the admin.
    mimes: ["image/png", "image/jpeg", "image/webp", "image/gif"],
    exts: ["png", "jpg", "jpeg", "webp", "gif"],
    maxBytes: 4 * 1024 * 1024,
    label: "branding image",
  },
  "payment-methods": {
    // Wallet logos and banners for the platform payment methods — public
    // display assets uploaded by the admin (aspect ratios preserved client-side).
    mimes: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"],
    exts: ["png", "jpg", "jpeg", "webp", "gif", "svg"],
    maxBytes: 2 * 1024 * 1024,
    label: "payment method image",
  },
  "card-rates": {
    // Card images/logos and optional banners for the "Latest Card Rates"
    // catalog — public display assets uploaded by the admin (aspect ratios
    // preserved client-side, never distorted).
    mimes: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"],
    exts: ["png", "jpg", "jpeg", "webp", "gif", "svg"],
    maxBytes: 4 * 1024 * 1024,
    label: "card image",
  },
};

export function storageRule(kind: UploadKind) {
  return RULES[kind];
}

function extFor(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  if (mime === "image/svg+xml") return "svg";
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/webm") return "webm";
  if (mime === "video/quicktime") return "mov";
  return "bin";
}

/** Storage keys look like "<kind>/<ownerId>/<timestamp>-<random>.<ext>" and never contain traversal characters. */
export function isValidStorageKey(key: string): boolean {
  return /^[a-z-]+(\/[A-Za-z0-9._-]+)+$/.test(key);
}

// ---------------------------------------------------------------------------
// Magic-byte sniffing — the declared MIME is never trusted on its own
// (same policy as the main app's upload routes). A renamed executable or
// HTML payload riding an image/* declaration is rejected before it ever
// reaches storage. SVG (XML text) and generic video containers get a
// best-effort signature check appropriate to their format.
// ---------------------------------------------------------------------------

function sniffImage(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...Array.from(bytes.subarray(start, start + len)));
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (ascii(0, 3) === "GIF") return "image/gif";
  return null;
}

function signatureMatches(mime: string, bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...Array.from(bytes.subarray(start, start + len)));
  switch (mime) {
    case "image/jpeg":
    case "image/png":
    case "image/webp":
    case "image/gif":
      return sniffImage(bytes) === mime;
    case "image/svg+xml": {
      // Text format: an SVG starts with an XML prolog or an <svg root tag
      // (whitespace/BOM tolerated) — anything else (e.g. a renamed binary)
      // is rejected.
      const head = ascii(0, Math.min(bytes.length, 512)).replace(/^[\uFEFF\s]*/, "").toLowerCase();
      return head.startsWith("<?xml") || head.startsWith("<svg") || head.startsWith("<!doctype svg");
    }
    case "video/mp4":
    case "video/quicktime":
      return ascii(4, 4) === "ftyp";
    case "video/webm":
      return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    default:
      return false;
  }
}

/** Validates and persists an uploaded file to the private Supabase bucket. Returns the storage key. */
export async function saveUpload(file: File, kind: UploadKind, ownerId: string): Promise<string> {
  const rule = RULES[kind];
  const mime = (file.type || "").toLowerCase();
  if (!rule.mimes.includes(mime)) {
    throw new ApiError(400, `Unsupported file type for ${rule.label}. Allowed: ${rule.exts.join(", ")}.`);
  }
  if (file.size <= 0) throw new ApiError(400, `The uploaded ${rule.label} file is empty.`);
  if (file.size > rule.maxBytes) {
    throw new ApiError(400, `The ${rule.label} exceeds the ${Math.round(rule.maxBytes / (1024 * 1024))} MB limit.`);
  }
  const raw = await file.arrayBuffer();
  const bytes = new Uint8Array(raw);
  // Magic-byte check: the file's real signature must match its declared type,
  // so a renamed file can never ride through (member-reachable screenshots
  // and proofs included).
  if (!signatureMatches(mime, bytes)) {
    throw new ApiError(400, `This file's contents do not match its declared type (${mime}) — please upload a valid ${rule.label}.`);
  }
  const ext = rule.exts.includes(mime.split("/")[1]?.replace("quicktime", "mov").replace("svg+xml", "svg") ?? "") ? extFor(mime) : "bin";
  const key = `${kind}/${ownerId}/${Date.now().toString(36)}-${randomBytes(8).toString("hex")}.${ext}`;
  await sbUploadObject(key, raw, mime);
  return key;
}

export async function uploadExists(key: string): Promise<boolean> {
  if (!isValidStorageKey(key)) return false;
  return sbObjectExists(key);
}
