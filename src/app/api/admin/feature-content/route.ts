import { NextRequest } from 'next/server'
import { supabase, nowIso } from '@/lib/supabase'
import { guard, ok, fail, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import { emitRealtime } from '@/lib/realtime'

const cleanUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null
  try { const u = new URL(value.trim()); return ['http:', 'https:'].includes(u.protocol) ? u.toString() : null } catch { return null }
}

function isYouTubeUrl(value: string) { try { const host = new URL(value).hostname.toLowerCase().replace(/^www\./, ''); return host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com') } catch { return false } }

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin(); if (!admin) return errors.forbidden()
    const kind = req.nextUrl.searchParams.get('kind')
    const table = kind === 'tutorials' ? 'mux_feature_tutorials' : kind === 'statuses' ? 'mux_status_updates' : null
    if (!table) return fail('Unknown content type.')
    const { data, error } = await supabase.from(table).select('*').order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return ok({ items: data ?? [] })
  })
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin(); if (!admin) return errors.forbidden()
    const body = await req.json().catch(() => null) as Record<string, unknown> | null
    if (!body || !['tutorials', 'statuses'].includes(String(body.kind))) return fail('Invalid content details.')
    const kind = String(body.kind)
    const now = nowIso()
    let row: Record<string, unknown>
    let table: string
    if (kind === 'tutorials') {
      const title = String(body.title ?? '').trim(), description = String(body.description ?? '').trim(), videoUrl = cleanUrl(body.videoUrl)
      if (title.length < 3 || title.length > 120 || description.length > 500 || !videoUrl) return fail('Enter a valid title and supported video URL.')
      if (!isYouTubeUrl(videoUrl)) return fail('Feature tutorials currently require a YouTube video URL.')
      table = 'mux_feature_tutorials'; row = { title, description, video_url: videoUrl, icon: String(body.icon || 'play-circle').slice(0, 40), display_order: Number.isFinite(Number(body.displayOrder)) ? Math.trunc(Number(body.displayOrder)) : 0, is_active: body.isActive !== false, created_by: admin.id, created_at: now, updated_at: now }
    } else {
      const title = String(body.title ?? '').trim(), content = String(body.content ?? '').trim(), mediaUrl = body.mediaUrl ? cleanUrl(body.mediaUrl) : null, linkUrl = body.linkUrl ? cleanUrl(body.linkUrl) : null
      if (title.length < 2 || title.length > 120 || content.length < 1 || content.length > 2000 || (body.mediaUrl && !mediaUrl) || (body.linkUrl && !linkUrl)) return fail('Check the status title, message and URLs.')
      const expiry = body.expiresAt ? new Date(String(body.expiresAt)) : null
      if (expiry && !Number.isFinite(expiry.getTime())) return fail('Invalid expiry date.')
      table = 'mux_status_updates'; row = { title, content, media_url: mediaUrl, link_url: linkUrl, expires_at: expiry?.toISOString() ?? null, is_active: body.isActive !== false, created_by: admin.id, created_at: now, updated_at: now }
    }
    const { data, error } = await supabase.from(table).insert(row).select('*').single()
    if (error) throw new Error(error.message)
    await emitRealtime({ event: 'feature-content:changed', room: 'all', payload: { kind } })
    return ok({ item: data })
  })
}
