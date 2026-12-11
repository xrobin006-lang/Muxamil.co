'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Loader2 } from 'lucide-react'
import { UserAvatar } from './user-avatar'
import { VerifiedBadge } from './verified-badge'
import { ProfileAvatarWithStatus } from './profile-avatar-with-status'
import { StatusViewer } from './status-viewer'
import { StatusPublisher } from './status-publisher'
import { apiGet, apiJson } from '@/lib/api-client'
import { useAppStore } from '@/stores/app-store'
import { useSocketEvent } from '@/hooks/use-realtime'
import { cn } from '@/lib/utils'
import type { StatusGroupDTO, StatusItemDTO, StatusViewerDTO } from '@/lib/types'

/**
 * Status Updates row (spec §4.4) — horizontal strip near the top of the
 * Dashboard: "My status" bubble first (with + when the user may publish),
 * then one bubble per author with active statuses. Unseen bubbles pulse.
 * Clicking a bubble opens the full-screen StatusViewer starting at that
 * author's first unseen item.
 */

type StatusRowResponse = {
  groups: StatusGroupDTO[]
  canPublish: boolean
  publishingEnabled: boolean
}

export function StatusRow({ compact = false }: { compact?: boolean }) {
  const user = useAppStore((s) => s.user)
  const [data, setData] = useState<StatusRowResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerGroupIndex, setViewerGroupIndex] = useState(0)
  const [publisherOpen, setPublisherOpen] = useState(false)
  const loadSeq = useRef(0)

  const visitorIdRef = useRef<string | null>(null)
  useEffect(() => {
    try {
      let id = window.localStorage.getItem('mux-visitor-id')
      if (!id) {
        id = crypto.randomUUID().replace(/-/g, '').slice(0, 24)
        window.localStorage.setItem('mux-visitor-id', id)
      }
      visitorIdRef.current = id
    } catch {
      /* private mode */
    }
  }, [])

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    try {
      const res = await fetch('/api/statuses', {
        credentials: 'same-origin',
        headers: visitorIdRef.current ? { 'X-Mux-Visitor': visitorIdRef.current } : {},
      })
      const json = (await res.json()) as StatusRowResponse
      if (seq === loadSeq.current) setData(json)
    } catch {
      /* keep whatever we had */
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Initial load via a macrotask so the effect body stays render-safe.
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  // Live refresh when statuses change (admin publishes, expiry, moderation).
  useSocketEvent('status:new', () => void load())
  useSocketEvent('status:updated', () => void load())
  useSocketEvent('status:removed', () => void load())

  const groups = useMemo(() => data?.groups ?? [], [data])
  const myGroup = useMemo(() => groups.find((g) => g.author.id === user?.id), [groups, user?.id])
  const otherGroups = useMemo(() => groups.filter((g) => g.author.id !== user?.id), [groups, user?.id])

  const openViewer = (groupIndex: number, startItem?: number) => {
    setViewerGroupIndex(groupIndex)
    // Start at the first unseen item for that author when not specified.
    if (startItem === undefined) {
      const g = groups[groupIndex]
      if (g) {
        const firstUnseen = g.items.findIndex((i) => i.seen === false)
        // index -1 → all seen → start at 0
        setViewerStartItem(firstUnseen >= 0 ? firstUnseen : 0)
      }
    } else {
      setViewerStartItem(startItem)
    }
    setViewerOpen(true)
  }
  const [viewerStartItem, setViewerStartItem] = useState(0)

  const fetchViewers = useCallback(async (statusId: string): Promise<StatusViewerDTO[]> => {
    try {
      const res = await apiGet<{ viewers: StatusViewerDTO[] | null }>(`/api/statuses/${statusId}`)
      return res.viewers ?? []
    } catch {
      return []
    }
  }, [])

  if (loading && groups.length === 0) {
    return (
      <section aria-label="Status updates" className="space-y-2">
        <RowLabel loading />
        <div className="flex gap-3 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col items-center gap-1.5" aria-hidden="true">
              <div className="h-16 w-16 animate-pulse rounded-full bg-muted" />
              <div className="h-2.5 w-12 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      </section>
    )
  }

  if (groups.length === 0 && !data?.canPublish) return null

  return (
    <section aria-label="Status updates" className={cn('space-y-2', compact && 'space-y-1.5')}>
      <RowLabel />
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1.5 scrollbar-thin">
        {/* My status / publish bubble */}
        {(data?.canPublish || myGroup) && (
          <div className="flex shrink-0 flex-col items-center gap-1.5">
            <div className="relative">
              <ProfileAvatarWithStatus
                hasStatus={!!myGroup}
                allSeen
                size="lg"
                onClick={() => (myGroup ? openViewer(groups.indexOf(myGroup), 0) : setPublisherOpen(true))}
                ariaLabel={myGroup ? 'My status' : 'Add status'}
              >
                <UserAvatar name={user?.fullName ?? 'You'} url={user?.avatarUrl ?? null} size="lg" />
              </ProfileAvatarWithStatus>
              {data?.canPublish && (
                <button
                  type="button"
                  onClick={() => setPublisherOpen(true)}
                  aria-label="Publish a status"
                  className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-background transition hover:bg-primary/90"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <span className="max-w-[64px] truncate text-[11px] font-medium text-muted-foreground">
              {myGroup ? 'My status' : 'Add status'}
            </span>
          </div>
        )}

        {/* Other authors */}
        {otherGroups.map((g) => {
          const idx = groups.indexOf(g)
          return (
            <div key={g.author.id} className="flex shrink-0 flex-col items-center gap-1.5">
              <ProfileAvatarWithStatus
                hasStatus
                allSeen={g.allSeen}
                size="lg"
                onClick={() => openViewer(idx)}
                ariaLabel={`View ${g.author.fullName}'s status`}
              >
                <UserAvatar name={g.author.fullName} url={g.author.avatarUrl} size="lg" />
              </ProfileAvatarWithStatus>
              <span className="flex max-w-[64px] items-center gap-0.5 text-[11px] font-medium text-muted-foreground">
                <span className="truncate" dir="auto">{g.author.fullName.split(' ')[0]}</span>
                {g.author.isVerified && <VerifiedBadge className="h-3 w-3 shrink-0" />}
              </span>
            </div>
          )
        })}
      </div>

      {/* Full-screen viewer */}
      {viewerOpen && (
        <StatusViewer
          groups={groups}
          startGroupIndex={viewerGroupIndex}
          open={viewerOpen}
          startItem={viewerStartItem}
          onClose={() => {
            setViewerOpen(false)
            void load() // refresh seen marks
          }}
          onOpenViewers={fetchViewers}
        />
      )}

      {/* Publisher (admin + permitted users) */}
      {publisherOpen && (
        <StatusPublisher
          open={publisherOpen}
          onClose={() => setPublisherOpen(false)}
          onPublished={() => void load()}
        />
      )}
    </section>
  )
}

function RowLabel({ loading }: { loading?: boolean }) {
  return (
    <div className="flex items-center gap-2 px-1">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Status Updates
      </span>
      {loading && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" aria-hidden="true" />}
    </div>
  )
}
