import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth'
import { getGoogleDriveOAuthConfig } from '@/lib/google-drive-storage'

export const dynamic = 'force-dynamic'

export async function GET() {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  const config = getGoogleDriveOAuthConfig()
  if (!config) return NextResponse.json({ error: 'Google Drive OAuth is not configured yet.' }, { status: 503 })

  const state = randomBytes(32).toString('base64url')
  const cookieStore = await cookies()
  cookieStore.set('mux_drive_oauth_state', state, {
    httpOnly: true, secure: true, sameSite: 'lax',
    path: '/api/admin/storage/google', maxAge: 600,
  })

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', config.clientId)
  url.searchParams.set('redirect_uri', config.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', 'openid email profile https://www.googleapis.com/auth/drive.file')
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', 'consent')
  url.searchParams.set('include_granted_scopes', 'true')
  url.searchParams.set('state', state)
  return NextResponse.redirect(url)
}
