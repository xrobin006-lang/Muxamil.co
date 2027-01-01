import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { requireAdmin } from '@/lib/auth'
import { getGoogleDriveOAuthConfig, registerGoogleDriveAccount } from '@/lib/google-drive-storage'

export const dynamic = 'force-dynamic'

function redirectResult(request: NextRequest, key: 'driveConnected' | 'driveError', value: string) {
  const result = NextResponse.redirect(new URL(`/?${key}=${encodeURIComponent(value.slice(0, 180))}`, request.url))
  result.cookies.set('mux_drive_oauth_state', '', {
    httpOnly: true, secure: true, sameSite: 'lax',
    path: '/api/admin/storage/google', maxAge: 0,
  })
  return result
}

export async function GET(request: NextRequest) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.redirect(new URL('/', request.url))
  const query = request.nextUrl.searchParams
  if (query.get('error')) return redirectResult(request, 'driveError', 'Google authorization was cancelled.')

  const code = query.get('code')
  const state = query.get('state')
  const cookieState = (await cookies()).get('mux_drive_oauth_state')?.value
  if (!code || !state || !cookieState) {
    return redirectResult(request, 'driveError', 'Google authorization could not be verified. Try connecting again.')
  }
  const left = Buffer.from(state)
  const right = Buffer.from(cookieState)
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return redirectResult(request, 'driveError', 'Google authorization state did not match. Try connecting again.')
  }

  const config = getGoogleDriveOAuthConfig()
  if (!config) return redirectResult(request, 'driveError', 'Google Drive OAuth is not configured on the website.')

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: config.clientId, client_secret: config.clientSecret,
        redirect_uri: config.redirectUri, grant_type: 'authorization_code',
      }),
      cache: 'no-store',
    })
    const tokenData = await tokenResponse.json() as {
      access_token?: string; refresh_token?: string; error_description?: string
    }
    if (!tokenResponse.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || 'Google could not authorize this account.')
    }
    const account = await registerGoogleDriveAccount({
      accessToken: tokenData.access_token, refreshToken: tokenData.refresh_token,
    })
    return redirectResult(request, 'driveConnected', account.email)
  } catch (error) {
    return redirectResult(request, 'driveError', error instanceof Error ? error.message : 'Google Drive connection failed.')
  }
}
