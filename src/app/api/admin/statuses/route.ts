import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import { supabase, nowIso } from '@/lib/supabase'
import {
  listAllStatusesForAdmin,
  getStatusSettings,
  setStatusSettings,
  grantStatusPermission,
  listStatusPermissions,
  removeStatusItem,
  hardDeleteStatus,
  getStatusItem,
  statusViewCount,
  statusViewers,
  resolveViewers,
  saveStatusItem,
  emitStatusRealtime,
  type StatusWithMeta,
} from '@/lib/status-store'
import type { StatusItemDTO } from '@/lib/types'

/**
 * Admin → Status Management (spec §9.1/§9.2).
 *
 * GET  (default)  → every status (active + expired + hidden) with view counts
 * GET  ?view=permissions → permitted publishers (resolved profiles)
 * GET  ?view=settings    → global publishing settings
 * GET  ?view=viewers&id= → viewer list for one status
 *
 * PATCH  { settings }            → update global switches
 * PATCH  { grant: {userId, granted} } → grant/revoke one member's permission
 * PATCH  { extend: {id, hours} } → extend an active status's expiry
 * PATCH  { restore: {id} }       → un-hide a moderated status
 * PATCH  { hide: {id} }          → soft-hide (moderation)
 * DELETE ?id=                    → hard delete one status
 */

function itemOut(s: StatusWithMeta, views: number): StatusItemDTO & { hidden: boolean; expired: boolean; userId: string } {
  return {
    id: s.id,
    kind: s.kind,
    mediaUrl: s.mediaUrl ?? null,
    mimeType: s.mimeType ?? null,
    youtubeUrl: s.youtubeUrl ?? null,
    text: s.text ?? null,
    textAlign: s.textAlign ?? null,
    textBg: s.textBg ?? null,
    linkUrl: s.linkUrl ?? null,
    linkTitle: s.linkTitle ?? null,
    linkDesc: s.linkDesc ?? null,
    caption: s.caption ?? null,
    visibility: s.visibility,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    userId: s.userId,
    hidden: s.hidden,
    expired: s.expired,
    viewsCount: views,
  }
}

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    const view = req.nextUrl.searchParams.get('view') ?? 'list'

    if (view === 'settings') {
      return ok({ settings: await getStatusSettings() })
    }

    if (view === 'permissions') {
      const perms = await listStatusPermissions()
      const ids = perms.map((p) => p.userId).filter((id) => /^[0-9a-f-]{36}$/i.test(id))
      const users: Array<{ userId: string; fullName: string; username: string | null; avatarUrl: string | null; grantedAt: string }> = []
      if (ids.length > 0) {
        const { data, error } = await supabase
          .from('mux_profiles')
          .select('id,full_name,username,avatar_url')
          .in('id', ids)
          .limit(200)
        if (error) throw new Error(error.message)
        const byId = new Map(
          ((data ?? []) as Array<{ id: string; full_name: string | null; username: string | null; avatar_url: string | null }>).map(
            (p) => [p.id, p]
          )
        )
        for (const p of perms) {
          const u = byId.get(p.userId)
          if (u) {
            users.push({
              userId: p.userId,
              fullName: u.full_name || 'Member',
              username: u.username,
              avatarUrl: u.avatar_url,
              grantedAt: p.at,
            })
          }
        }
      }
      return ok({ permitted: users })
    }

    if (view === 'viewers') {
      const id = req.nextUrl.searchParams.get('id') ?? ''
      if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')
      const entries = await statusViewers(id)
      const viewers = await resolveViewers(entries)
      return ok({ viewers })
    }

    // Default: full list with author profiles + view counts.
    const statuses = await listAllStatusesForAdmin()
    const authorIds = [...new Set(statuses.map((s) => s.userId))]
    const authors = new Map<string, { fullName: string; username: string | null; avatarUrl: string | null }>()
    if (authorIds.length > 0) {
      const { data, error } = await supabase
        .from('mux_profiles')
        .select('id,full_name,username,avatar_url')
        .in('id', authorIds)
        .limit(200)
      if (!error && data) {
        for (const p of (data ?? []) as Array<{ id: string; full_name: string; username: string | null; avatar_url: string | null }>) {
          authors.set(p.id, { fullName: p.full_name || 'Member', username: p.username, avatarUrl: p.avatar_url })
        }
      }
    }
    const items = await Promise.all(
      statuses.map(async (s) => ({ ...itemOut(s, await statusViewCount(s.id)), author: authors.get(s.userId) ?? null }))
    )
    return ok({ statuses: items })
  })
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()

    type PatchBody = {
      settings?: { publishingEnabled?: boolean; publishingMode?: 'disabled' | 'individual' | 'all-members' }
      grant?: { userId: string; granted: boolean }
      extend?: { id: string; hours: number }
      restore?: { id: string }
      hide?: { id: string }
    }
    const body = (await req.json().catch(() => null)) as PatchBody | null
    if (!body) return fail('Invalid request body.')

    if (body.settings && typeof body.settings === 'object') {
      const current = await getStatusSettings()
      // publishingMode (spec §9A) supersedes the legacy boolean; both are
      // accepted so existing writers keep working. An explicit mode write is
      // persisted as-is; a legacy-only write derives the mode from the boolean
      // (true → 'individual', false → 'disabled') — identical previous rule.
      const mode = body.settings.publishingMode
      const validMode: 'disabled' | 'individual' | 'all-members' | undefined =
        mode === 'disabled' || mode === 'individual' || mode === 'all-members' ? mode : undefined
      const enabled =
        typeof body.settings.publishingEnabled === 'boolean' ? body.settings.publishingEnabled : current.publishingEnabled
      const next = {
        publishingEnabled: enabled,
        publishingMode: validMode ?? (enabled ? 'individual' : 'disabled'),
      }
      await setStatusSettings(next)
      return ok({ settings: next })
    }

    if (body.grant && typeof body.grant.userId === 'string' && typeof body.grant.granted === 'boolean') {
      const { userId, granted } = body.grant
      if (!/^[0-9a-f-]{36}$/i.test(userId)) return fail('Invalid user id.')
      // Verify the user exists before granting.
      const { data } = await supabase.from('mux_profiles').select('id,role').eq('id', userId).maybeSingle()
      if (!data) return fail('User not found.')
      const role = (data as { role: string | null }).role
      if (granted && role === 'admin') return fail('Admins already have publishing permission.')
      await grantStatusPermission(userId, granted, admin.id)
      return ok({ success: true })
    }

    if (body.extend && typeof body.extend.id === 'string' && typeof body.extend.hours === 'number') {
      const { id, hours } = body.extend
      if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')
      if (!Number.isFinite(hours) || hours < 1 || hours > 168) return fail('Extension must be 1–168 hours.')
      const item = await getStatusItem(id)
      if (!item) return errors.notFound('Status')
      const base = Math.max(Date.parse(item.expiresAt), Date.now())
      item.expiresAt = new Date(base + hours * 60 * 60 * 1000).toISOString()
      await saveStatusItem(item)
      await emitStatusRealtime('status:updated', { id })
      return ok({ status: item })
    }

    if (body.restore && typeof body.restore.id === 'string') {
      const id = body.restore.id
      if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')
      const item = await getStatusItem(id)
      if (!item) return errors.notFound('Status')
      item.removedAt = null
      await saveStatusItem(item)
      await emitStatusRealtime('status:updated', { id })
      return ok({ status: item })
    }

    if (body.hide && typeof body.hide.id === 'string') {
      const id = body.hide.id
      if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')
      await removeStatusItem(id)
      await emitStatusRealtime('status:updated', { id })
      return ok({ success: true })
    }

    return fail('Unsupported action.')
  })
}

export async function DELETE(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.forbidden()
    const id = req.nextUrl.searchParams.get('id') ?? ''
    if (!/^[A-Za-z0-9-]{10,40}$/.test(id)) return fail('Invalid status id.')
    const item = await getStatusItem(id)
    if (!item) return errors.notFound('Status')
    await hardDeleteStatus(id)
    await emitStatusRealtime('status:removed', { id })
    return ok({ success: true })
  })
}
