import { NextRequest, NextResponse } from 'next/server'
import { fetchGoogleDriveMedia, verifyGoogleDriveMediaSignature } from '@/lib/google-drive-storage'

export const dynamic = 'force-dynamic'
type RouteContext = { params: Promise<{ connectionKey: string; fileId: string }> }

export async function GET(request: NextRequest, context: RouteContext) {
  const { connectionKey, fileId } = await context.params
  if (
    !/^[a-f0-9]{24}$/.test(connectionKey) ||
    !/^[A-Za-z0-9_-]{10,200}$/.test(fileId) ||
    !(await verifyGoogleDriveMediaSignature(connectionKey, fileId, request.nextUrl.searchParams.get('sig')))
  ) return NextResponse.json({ error: 'Media not found.' }, { status: 404 })

  try {
    const upstream = await fetchGoogleDriveMedia(connectionKey, fileId, request.headers.get('range'))
    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json({ error: 'Media is temporarily unavailable.' }, { status: 503 })
    }
    const headers = new Headers()
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    headers.set('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400')
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Content-Disposition', 'inline')
    return new NextResponse(upstream.body, { status: upstream.status, headers })
  } catch {
    return NextResponse.json({ error: 'Media is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
