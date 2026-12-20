// Shared helpers for API route handlers: typed errors, JSON responses,
// authorization guards and client IP extraction.

import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@/generated/wg-prisma";
import { getSessionUser } from "@/lib/wg/auth";
import { SbError } from "@/lib/wg/supabase";

export class ApiError extends Error {
  /** Optional structured payload merged into the JSON error response —
   * e.g. machine-readable daily-limit info the UI can act on. */
  extra?: Record<string, unknown>;

  constructor(
    public status: number,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    if (extra) this.extra = extra;
  }
}

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data as object, init);
}

export function fail(message: string, status = 400, extra?: Record<string, unknown>): NextResponse {
  return NextResponse.json({ error: message, ...(extra ?? {}) }, { status });
}

/** Wraps a handler so ApiErrors (and Supabase errors) become clean JSON responses. */
function databaseErrorCode(err: unknown): string | null {
  if (!err || typeof err !== "object" || !("code" in err)) return null;
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function databaseErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err ?? "");
}

/** Return clear, safe diagnostics without exposing connection strings/query data. */
export async function handle(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) return fail(err.message, err.status, err.extra);
    if (err instanceof SbError) {
      const status = err.status >= 400 && err.status < 600 ? err.status : 502;
      return fail(err.message, status);
    }

    const code = databaseErrorCode(err);
    const message = databaseErrorMessage(err);
    if (/WORK_GUIDELINE_DATABASE_URL|Environment variable not found/i.test(message)) {
      console.error("[work-guideline] database configuration is missing or invalid:", message);
      return fail(
        "Work Hub database connection is not configured correctly. Please contact the site administrator.",
        503,
        { code: "WORK_HUB_DATABASE_CONFIG" },
      );
    }
    if (code === "P2021" || code === "P2022") {
      console.error("[work-guideline] database schema mismatch:", code, message);
      return fail(
        "The Work Hub database schema is incomplete or outdated. The administrator must apply the supplied Work Hub migration.",
        503,
        { code: "WORK_HUB_SCHEMA_MISMATCH" },
      );
    }
    if (
      ["P1001", "P1002", "P1008", "P1017", "P2024", "P2028", "P2034"].includes(code ?? "") ||
      /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|socket hang up|connection terminated|timed out fetching a new connection|fetch failed|network request failed|failed to fetch|temporary failure in name resolution/i.test(message)
    ) {
      console.warn("[work-guideline] temporary database connection problem:", code ?? "network", message);
      return NextResponse.json(
        { error: "Work Hub is temporarily reconnecting to its database. Your account has not been signed out. Please retry.", code: "WORK_HUB_DATABASE_TEMPORARY" },
        { status: 503, headers: { "Retry-After": "3", "Cache-Control": "no-store" } },
      );
    }

    const reference = crypto.randomUUID().slice(0, 8);
    console.error(`[work-guideline-api:${reference}] unhandled error:`, err);
    return fail(`Internal server error. Please try again. Reference: ${reference}.`, 500);
  }
}

export async function requireUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "Authentication required. Please sign in.");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new ApiError(403, "Administrator access required.");
  return user;
}

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function readJson<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError(400, "Invalid request body.");
  }
}

export function sanitizeText(value: string, maxLength = 2000): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, maxLength);
}

/** Mask a sensitive identifier for safe display: keeps first/last chars only. */
export function maskSensitive(value: string): string {
  const v = value.trim();
  if (v.length <= 4) return "•".repeat(Math.max(v.length, 4));
  return `${v.slice(0, 2)}${"•".repeat(Math.min(v.length - 4, 12))}${v.slice(-2)}`;
}
