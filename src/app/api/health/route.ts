import { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

/**
 * Liveness: GET /api/health → 200 {"ok":true,...} (the form every existing
 * consumer — healthcheck.sh, deploy.sh, watchdog.ts, uptime probes — expects).
 * Cheap by design: no database, no sidecar, no secrets in the payload.
 *
 * Readiness: GET /api/health?deps=1 additionally probes the two runtime
 * dependencies (Supabase auth liveness + the realtime sidecar control API)
 * with 4s timeouts, answering 503 with per-dependency booleans when something
 * is down. Results are cached for 15s so monitoring cannot use the endpoint to
 * hammer the dependencies. Only reachability flags are ever exposed — no
 * connection strings, headers, or credentials.
 */

const START_AT = Date.now()
const startedIso = new Date().toISOString()

type Deps = { supabase: boolean; realtime: boolean; checkedAt: string }
let depsCache: { value: Deps; expiresAt: number } | null = null

async function probeSupabase(): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!url) return false
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    // Liveness hit on the Supabase auth service. Newer Supabase gateways
    // reject /auth/v1/health without an apikey header (401), so the PUBLIC
    // publishable key is attached when present — it is safe to send (it is
    // already browser-visible by design) and the response only carries the
    // GoTrue version banner. No secrets are exposed by the probe result.
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/health`, {
      headers: key ? { apikey: key } : undefined,
      signal: controller.signal,
      cache: 'no-store',
    })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

async function probeRealtime(): Promise<boolean> {
  const base = process.env.REALTIME_SERVICE_URL || 'http://localhost:3004'
  const key = process.env.INTERNAL_API_KEY || ''
  if (!key) return false
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    // An authenticated probe: 401 proves the sidecar is UP and verifying;
    // 200/404 also prove liveness. Only network failure/timeout = down.
    const res = await fetch(`${base.replace(/\/$/, '')}/health`, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'x-internal-key': key },
    })
    return res.status > 0 && res.status < 500
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function GET(req: NextRequest) {
  const base = {
    ok: true,
    service: 'commhub-web',
    uptimeSec: Math.floor((Date.now() - START_AT) / 1000),
    startedAt: startedIso,
  }

  if (req.nextUrl.searchParams.get('deps') !== '1') {
    return NextResponse.json(base, { headers: { 'Cache-Control': 'no-store' } })
  }

  const now = Date.now()
  if (!depsCache || depsCache.expiresAt <= now) {
    const [supabase, realtime] = await Promise.all([probeSupabase(), probeRealtime()])
    depsCache = { value: { supabase, realtime, checkedAt: new Date().toISOString() }, expiresAt: now + 15_000 }
  }
  const deps = depsCache.value
  const ok = deps.supabase && deps.realtime
  return NextResponse.json(
    { ...base, ok, deps },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  )
}
