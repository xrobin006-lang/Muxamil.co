import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import {
  buildStatusItem,
  saveStatusItem,
  canPublishStatus,
  statusPublishRateOk,
  listActiveStatuses,
  emitStatusRealtime,
  type PublishStatusInput,
} from '@/lib/status-store'

/**
 * Publish a status (spec §4.2). Permission is enforced SERVER-SIDE:
 * admins always pass; permitted members pass; everyone else 403s — the same
 * check runs on any direct API call, not just the UI.
 */
export async function POST(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser()
    if (!user) return errors.unauthorized()

    const permission = await canPublishStatus(user.id, user.role)
    if (!permission.allowed) {
      return fail(permission.reason ?? 'You do not have permission to publish statuses.', 403)
    }
    if (!statusPublishRateOk(user.id)) {
      return fail('You are publishing too quickly. Please wait a moment.', 429)
    }

    const body = (await req.json().catch(() => null)) as Partial<PublishStatusInput> | null
    if (!body || typeof body.kind !== 'string') return fail('Invalid status payload.')

    const input: PublishStatusInput = {
      kind: body.kind as PublishStatusInput['kind'],
      mediaUrl: body.mediaUrl ?? null,
      mimeType: body.mimeType ?? null,
      fileSize: typeof body.fileSize === 'number' ? body.fileSize : null,
      youtubeUrl: body.youtubeUrl ?? null,
      text: body.text ?? null,
      textAlign: body.textAlign ?? null,
      textBg: body.textBg ?? null,
      linkUrl: body.linkUrl ?? null,
      linkTitle: body.linkTitle ?? null,
      linkDesc: body.linkDesc ?? null,
      caption: body.caption ?? null,
      visibility: body.visibility === 'members' ? 'members' : 'public',
      expiresInH: typeof body.expiresInH === 'number' ? body.expiresInH : null,
    }

    const built = buildStatusItem(user.id, input)
    if (!built.ok) return fail(built.error)

    await saveStatusItem(built.item)
    await emitStatusRealtime('status:new', { userId: user.id, id: built.item.id })

    return ok({ status: { ...built.item } })
  })
}

/**
 * Delete the caller's OWN status (members can remove their own; admins use
 * the admin moderation endpoints).
 */
export async function DELETE(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser()
    if (!user) return errors.unauthorized()
    const id = req.nextUrl.searchParams.get('id') ?? ''
    if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')

    const { getStatusItem, hardDeleteStatus } = await import('@/lib/status-store')
    const item = await getStatusItem(id)
    if (!item) return errors.notFound('Status')
    if (item.userId !== user.id && user.role !== 'admin') return errors.forbidden()

    await hardDeleteStatus(id)
    await emitStatusRealtime('status:removed', { id })
    return ok({ success: true })
  })
}
