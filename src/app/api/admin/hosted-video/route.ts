import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import {
  providerConfigured, desiredProvider, providerEnvNames, createUploadTicket,
  hostedVideoStatus, deleteHostedVideo, type DirectUploadTicket,
} from '@/lib/video-hosting'

/**
 * Admin hosted-video endpoints (spec §8) — Bunny Stream / Cloudflare Stream.
 *
 * POST   /api/admin/hosted-video          → mint a direct-upload ticket
 * PATCH  /api/admin/hosted-video          → verify upload at provider + report state
 * DELETE /api/admin/hosted-video?ref=<id>  → remove at provider (confirmed client-side)
 * GET    /api/admin/hosted-video          → configuration status (honest)
 *
 * Every call answers with the REAL provider state. When credentials are
 * absent the routes say so — they never fake an upload.
 */

export async function GET() {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()
    return ok({
      configured: providerConfigured(),
      provider: desiredProvider(),
      requiredEnv: providerEnvNames(),
      note: providerConfigured()
        ? 'Direct video uploads are enabled.'
        : 'Direct video uploads are NOT configured yet. Set the listed environment variables (server-side only) to enable them. YouTube uploads keep working meanwhile.',
    })
  })
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    if (!providerConfigured()) {
      return fail(
        `Direct video hosting is not configured. Required environment variables: ${providerEnvNames().join(', ')}.`,
        503,
      )
    }

    const body = (await req.json().catch(() => null)) as { title?: string } | null
    const title = String(body?.title ?? '').trim()
    if (title.length < 3) return fail('Provide the tutorial title (3+ characters) before uploading.')

    try {
      const ticket: DirectUploadTicket = await createUploadTicket(title)
      return ok({
        ticket: {
          provider: ticket.provider,
          videoId: ticket.videoId,
          uploadUrl: ticket.uploadUrl,
          authHeader: ticket.authHeader,
          expiresIn: ticket.expiresIn,
        },
        instructions: 'Send the file as a PUT (Bunny) or POST multipart (Cloudflare) to uploadUrl with the authHeader. Then call PATCH to verify.',
      })
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'The provider rejected the upload request.', 502)
    }
  })
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()
    if (!providerConfigured()) return fail('Direct video hosting is not configured.', 503)

    const body = (await req.json().catch(() => null)) as { provider?: string; videoId?: string } | null
    const provider = body?.provider === 'cloudflare' ? 'cloudflare' : body?.provider === 'bunny' ? 'bunny' : null
    const videoId = String(body?.videoId ?? '').trim()
    if (!provider || !/^[A-Za-z0-9_-]{6,64}$/.test(videoId)) return fail('Invalid provider or videoId.')

    try {
      const status = await hostedVideoStatus(provider, videoId)
      // Honest verification: 'ready' only when the provider says so.
      return ok({ status })
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Verification failed.', 502)
    }
  })
}

export async function DELETE(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()
    if (!providerConfigured()) return fail('Direct video hosting is not configured.', 503)

    const provider = req.nextUrl.searchParams.get('provider')
    const ref = req.nextUrl.searchParams.get('ref')
    if ((provider !== 'bunny' && provider !== 'cloudflare') || !ref || !/^[A-Za-z0-9_-]{6,64}$/.test(ref)) {
      return fail('Invalid provider or ref.')
    }
    try {
      await deleteHostedVideo(provider, ref)
      return ok({ success: true })
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'The video provider did not confirm deletion.', 502)
    }
  })
}
