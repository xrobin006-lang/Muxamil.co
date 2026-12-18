import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import {
  listActiveStatuses,
  getStatusSettings,
  canPublishStatus,
  hasSeenStatus,
  statusViewCount,
  type StatusItem,
} from '@/lib/status-store'
import { viewerKey } from '@/lib/feature-store'
import type { StatusAuthorDTO, StatusGroupDTO, StatusItemDTO } from '@/lib/types'

/**
 * Status row feed — grouped per author, newest item first.
 *
 * Visibility rules (server-enforced):
 *   • Anonymous visitors see PUBLIC statuses only (spec §4.1).
 *   • Signed-in members see public + 'members' statuses.
 *   • Hidden (moderated) and expired items never appear here.
 *
 * `mine=1` (signed-in) returns the caller's own group incl. members-only
 * items and view counts, for the "My status" bubble.
 */
export async function GET(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser()
    const now = new Date()

    const [items, settings] = await Promise.all([listActiveStatuses(now), getStatusSettings()])

    // Filter by visibility for this caller.
    const visible = items.filter((s) => {
      if (s.visibility === 'members' && !user) return false
      return true
    })

    const mine = req.nextUrl.searchParams.get('mine') === '1' && user

    // Batch author profiles.
    const authorIds = [...new Set(visible.map((s) => s.userId))]
    const authors = new Map<string, StatusAuthorDTO>()
    if (authorIds.length > 0) {
      const { data, error } = await supabase
        .from('mux_profiles')
        .select('id,full_name,username,avatar_url,is_verified,role')
        .in('id', authorIds)
        .limit(200)
      if (error) throw new Error(error.message)
      for (const p of (data ?? []) as Array<{
        id: string
        full_name: string | null
        username: string | null
        avatar_url: string | null
        is_verified: boolean | null
        role: string | null
      }>) {
        authors.set(p.id, {
          id: p.id,
          fullName: p.full_name || 'Member',
          username: p.username || '',
          avatarUrl: p.avatar_url,
          isVerified: !!p.is_verified,
          role: p.role || 'user',
        })
      }
    }

    const viewer = viewerKey(user?.id ?? null, req.headers.get('x-mux-visitor'))
    const ownerIds = new Set([user?.id ?? ''])

    const toDto = async (s: StatusItem): Promise<StatusItemDTO> => {
      const dto: StatusItemDTO = {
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
      }
      if (ownerIds.has(s.userId) || user?.role === 'admin') {
        dto.viewsCount = await statusViewCount(s.id)
        dto.seen = await hasSeenStatus(s.id, viewer)
      }
      return dto
    }

    // Group per author.
    const byAuthor = new Map<string, StatusItem[]>()
    for (const s of visible) byAuthor.set(s.userId, [...(byAuthor.get(s.userId) ?? []), s])

    const groups: StatusGroupDTO[] = []
    for (const [authorId, authorItems] of byAuthor) {
      const author = authors.get(authorId)
      if (!author) continue // author profile gone — hide the group
      const dtos: StatusItemDTO[] = []
      let viewsCount = 0
      let allSeen = true
      for (const s of authorItems.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
        const dto = await toDto(s)
        dtos.push(dto)
        viewsCount += dto.viewsCount ?? 0
        if (!dto.seen) allSeen = false
      }
      const isOwner = ownerIds.has(authorId)
      groups.push({
        author,
        items: dtos,
        latestAt: authorItems[0].createdAt,
        allSeen: isOwner ? true : allSeen,
        viewsCount: isOwner || user?.role === 'admin' ? viewsCount : 0,
      })
    }

    // Own group first, then unseen, then most recent.
    groups.sort((a, b) => {
      const aMine = ownerIds.has(a.author.id) ? 0 : 1
      const bMine = ownerIds.has(b.author.id) ? 0 : 1
      if (aMine !== bMine) return aMine - bMine
      if (a.allSeen !== b.allSeen) return a.allSeen ? 1 : -1
      return Date.parse(b.latestAt) - Date.parse(a.latestAt)
    })

    // Publishing permission for the caller (drives the "+" bubble).
    const permission = user
      ? await canPublishStatus(user.id, user.role)
      : { allowed: false, reason: undefined as string | undefined }

    return ok({
      groups: mine ? groups.filter((g) => g.author.id === user!.id) : groups,
      canPublish: !!user && permission.allowed,
      publishingEnabled: settings.publishingEnabled,
      // Spec §9A: which rule decided the permission (member UI shows why).
      publishingMode: settings.publishingMode ?? 'individual',
    })
  })
}
