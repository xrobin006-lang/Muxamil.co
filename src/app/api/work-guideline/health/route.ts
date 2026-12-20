import { NextResponse } from "next/server";
import { db } from "@/lib/wg/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public, non-sensitive readiness probe for uptime monitoring. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json(
      { ok: true, service: "work-hub", database: "connected", checkedAt: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
    console.error("[work-guideline-health] database probe failed:", code || "connection-error");
    return NextResponse.json(
      { ok: false, service: "work-hub", database: "unavailable", code: code || "DATABASE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "3" } },
    );
  }
}
