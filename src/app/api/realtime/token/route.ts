import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { SignJWT } from 'jose'
import { getActiveUser, verifySessionToken } from '@/lib/auth'
import { deriveRealtimeTokenKey } from '@/lib/realtime-token'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SESSION_COOKIE = 'commhub_session'
const TOKEN_TTL_SECONDS = 60

/**
 * Exchange the site's httpOnly session cookie for a short-lived, audience-
 * restricted ticket. The ticket is sent only in the Socket.IO handshake; the
 * long-lived browser session cookie is never sent to the separate sidecar.
 */
export async function GET() {
  const headers = {
    'Cache-Control': 'no-store, private',
    Pragma: 'no-cache',
    Vary: 'Cookie',
  }

  try {
    const user = await getActiveUser()
    if (!user) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers })
    }

    const cookieStore = await cookies()
    const sessionToken = cookieStore.get(SESSION_COOKIE)?.value
    if (!sessionToken) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers })
    }

    const sessionClaims = await verifySessionToken(sessionToken)
    if (!sessionClaims || sessionClaims.uid !== user.id) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers })
    }

    const sessionSecret = process.env.SESSION_SECRET
    if (!sessionSecret || Buffer.byteLength(sessionSecret, 'utf8') < 32) {
      console.error('[realtime-token] SESSION_SECRET is missing or too short')
      return NextResponse.json({ error: 'realtime unavailable' }, { status: 503, headers })
    }

    const now = Math.floor(Date.now() / 1000)
    const expiresAt = now + TOKEN_TTL_SECONDS
    const token = await new SignJWT({
      uid: user.id,
      sessionIat: sessionClaims.iat,
      scope: 'socket:connect',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer('muxamil-web')
      .setAudience('muxamil-realtime')
      .setIssuedAt(now)
      .setExpirationTime(expiresAt)
      .sign(deriveRealtimeTokenKey(sessionSecret))

    return NextResponse.json(
      { token, expiresAt: new Date(expiresAt * 1000).toISOString() },
      { headers },
    )
  } catch (error) {
    console.error(
      '[realtime-token] ticket issuance failed:',
      error instanceof Error ? error.message : 'unknown error',
    )
    return NextResponse.json({ error: 'realtime unavailable' }, { status: 503, headers })
  }
}
