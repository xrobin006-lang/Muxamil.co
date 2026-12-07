import { NextRequest } from 'next/server'
import { supabase, nowIso } from '@/lib/supabase'
import { guard, ok, fail, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import { emitRealtime } from '@/lib/realtime'

const isYouTubeUrl = (value: string) => { try { const host = new URL(value).hostname.toLowerCase().replace(/^www\./, ''); return host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com') } catch { return false } }
const validUrl = (v: unknown) => { if (typeof v !== 'string' || !v.trim()) return null; try { const u = new URL(v.trim()); return ['http:', 'https:'].includes(u.protocol) ? u.toString() : null } catch { return null } }

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const admin = await requireAdmin(); if (!admin) return errors.forbidden()
    const { id } = await ctx.params
    const body = await req.json().catch(() => null) as Record<string, unknown> | null
    if (!body || !['tutorials', 'statuses'].includes(String(body.kind))) return fail('Invalid update.')
    const kind = String(body.kind), table = kind === 'tutorials' ? 'mux_feature_tutorials' : 'mux_status_updates'
    const patch: Record<string, unknown> = { updated_at: nowIso() }
    if (typeof body.isActive === 'boolean') patch.is_active = body.isActive
    if (kind === 'tutorials') {
      if (typeof body.title === 'string') { if (body.title.trim().length < 3 || body.title.trim().length > 120) return fail('Invalid title.'); patch.title = body.title.trim() }
      if (typeof body.description === 'string') patch.description = body.description.trim().slice(0, 500)
      if (body.videoUrl !== undefined) { const url = validUrl(body.videoUrl); if (!url || !isYouTubeUrl(url)) return fail('Enter a valid YouTube URL.'); patch.video_url = url }
      if (body.displayOrder !== undefined) patch.display_order = Math.trunc(Number(body.displayOrder) || 0)
      if (typeof body.icon === 'string') patch.icon = body.icon.trim().slice(0, 40) || 'play-circle'
    } else {
      if (typeof body.title === 'string') { const title = body.title.trim(); if (title.length < 2 || title.length > 120) return fail('Status title must be 2–120 characters.'); patch.title = title }
      if (typeof body.content === 'string') { const content = body.content.trim(); if (!content || content.length > 2000) return fail('Status message must be 1–2000 characters.'); patch.content = content }
      if (body.mediaUrl !== undefined) { const url = body.mediaUrl ? validUrl(body.mediaUrl) : null; if (body.mediaUrl && !url) return fail('Invalid media URL.'); patch.media_url = url }
      if (body.linkUrl !== undefined) { const url = body.linkUrl ? validUrl(body.linkUrl) : null; if (body.linkUrl && !url) return fail('Invalid link URL.'); patch.link_url = url }
      if (body.expiresAt !== undefined) { const d = body.expiresAt ? new Date(String(body.expiresAt)) : null; if (d && !Number.isFinite(d.getTime())) return fail('Invalid expiry date.'); patch.expires_at = d?.toISOString() ?? null }
    }
    const { data, error } = await supabase.from(table).update(patch).eq('id', id).select('*').maybeSingle()
    if (error) throw new Error(error.message); if (!data) return fail('Content not found.', 404)
    await emitRealtime({ event: 'feature-content:changed', room: 'all', payload: { kind } })
    return ok({ item: data })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const admin = await requireAdmin(); if (!admin) return errors.forbidden()
    const { id } = await ctx.params, kind = req.nextUrl.searchParams.get('kind')
    const table = kind === 'tutorials' ? 'mux_feature_tutorials' : kind === 'statuses' ? 'mux_status_updates' : null
    if (!table) return fail('Unknown content type.')
    const { error } = await supabase.from(table).delete().eq('id', id)
    if (error) throw new Error(error.message)
    await emitRealtime({ event: 'feature-content:changed', room: 'all', payload: { kind } })
    return ok({ deleted: true })
  })
}
