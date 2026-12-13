'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  Ban,
  Clock,
  Eye,
  EyeOff,
  Globe2,
  History,
  Image as ImageIcon,
  Info,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Type,
  UserPlus,
  Users,
  Video,
  Youtube,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { apiGet, apiJson } from '@/lib/api-client'
import { useSocketEvent } from '@/hooks/use-realtime'
import { timeAgo } from '@/lib/pkt'
import { UserAvatar } from '../../components/user-avatar'
import { StatusPublisher } from '../../components/status-publisher'
import { cn } from '@/lib/utils'
import type { StatusItemDTO, StatusViewerDTO } from '@/lib/types'

/**
 * Admin → Status Management (spec §9.1/§9.2).
 *
 * Three tabs:
 *   • Active — live statuses: extend expiry, hide, delete
 *   • Expired/Hidden — history: restore, delete
 *   • Permissions — global publishing mode (all members / selected / off),
 *     grant/revoke individual member publishing, viewer lists. Individual
 *     grants survive every mode change — nothing is ever erased.
 */

type AdminStatus = StatusItemDTO & { userId: string; hidden: boolean; expired: boolean; author: { fullName: string; username: string | null; avatarUrl: string | null } | null }
type ListResponse = { statuses: AdminStatus[] }
type SettingsResponse = { settings: { publishingEnabled: boolean; publishingMode?: 'all-members' | 'individual' | 'disabled' } }
type PermittedResponse = { permitted: Array<{ userId: string; fullName: string; username: string | null; avatarUrl: string | null; grantedAt: string }> }
type UsersResponse = { users: Array<{ id: string; fullName: string; username: string | null; avatarUrl: string | null; role: string }> }
type ViewersResponse = { viewers: StatusViewerDTO[] | null }

/** Legacy-compatible mode normaliser (module scope — pure function). Old
 *  rows may lack publishingMode; derive it from the legacy boolean then. */
function normalizePublishingMode(s: SettingsResponse['settings']): 'all-members' | 'individual' | 'disabled' {
  const m = s.publishingMode
  return m === 'all-members' || m === 'individual' || m === 'disabled' ? m : s.publishingEnabled ? 'individual' : 'disabled'
}

const KIND_ICON = {
  image: ImageIcon,
  video: Video,
  youtube: Youtube,
  text: Type,
  link: Link2,
} as const

/** One selectable global-publishing mode option (spec §9A). */
function ModeCard({
  active,
  title,
  description,
  onClick,
}: {
  active: boolean
  title: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'rounded-xl border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active
          ? 'border-primary/60 bg-primary/[0.05] shadow-sm'
          : 'border-border bg-background hover:border-primary/30',
      )}
    >
      <span className="flex items-center gap-2">
        <span
          className={cn(
            'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2',
            active ? 'border-primary' : 'border-muted-foreground/40',
          )}
          aria-hidden="true"
        >
          {active && <span className="h-2 w-2 rounded-full bg-primary" />}
        </span>
        <span className={cn('text-sm font-semibold', active ? 'text-primary' : 'text-foreground')}>{title}</span>
      </span>
      <span className="mt-1 block pl-6 text-xs leading-relaxed text-muted-foreground">{description}</span>
    </button>
  )
}

export default function AdminStatuses({ initialTab }: { initialTab?: 'active' | 'history' | 'permissions' } = {}) {
  const [tab, setTab] = useState<'active' | 'history' | 'permissions'>(initialTab ?? 'active')
  const [items, setItems] = useState<AdminStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [publisherOpen, setPublisherOpen] = useState(false)
  const loadSeq = useRef(0)

  // Permissions tab state
  const [publishingMode, setPublishingMode] = useState<'all-members' | 'individual' | 'disabled'>('individual')
  const [permitted, setPermitted] = useState<PermittedResponse['permitted']>([])
  const [userSearch, setUserSearch] = useState('')
  const [userResults, setUserResults] = useState<UsersResponse['users']>([])
  const [userSearching, setUserSearching] = useState(false)
  const [togglingUser, setTogglingUser] = useState<string | null>(null)

  // Moderation dialogs
  const [extendTarget, setExtendTarget] = useState<AdminStatus | null>(null)
  const [extendHours, setExtendHours] = useState('24')
  const [deleteTarget, setDeleteTarget] = useState<AdminStatus | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [viewersTarget, setViewersTarget] = useState<AdminStatus | null>(null)
  const [viewers, setViewers] = useState<StatusViewerDTO[] | null>(null)

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    try {
      const [list, settings, perms] = await Promise.all([
        apiGet<ListResponse>('/api/admin/statuses'),
        apiGet<SettingsResponse>('/api/admin/statuses?view=settings'),
        apiGet<PermittedResponse>('/api/admin/statuses?view=permissions'),
      ])
      if (seq !== loadSeq.current) return
      setItems(list.statuses)
      setPublishingMode(normalizePublishingMode(settings.settings))
      setPermitted(perms.permitted)
    } catch (err) {
      if (seq === loadSeq.current) toast.error(err instanceof Error ? err.message : 'Could not load statuses.')
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Initial load via a macrotask so the effect body stays render-safe.
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  useSocketEvent('status:new', () => void load())
  useSocketEvent('status:updated', () => void load())
  useSocketEvent('status:removed', () => void load())

  // User search (debounced) — all state transitions happen inside the
  // timeout/async callbacks, never synchronously in the effect body.
  useEffect(() => {
    if (tab !== 'permissions') return
    const q = userSearch.trim()
    if (q.length < 2) {
      const t = window.setTimeout(() => setUserResults([]), 0)
      return () => window.clearTimeout(t)
    }
    const t = setTimeout(async () => {
      setUserSearching(true)
      try {
        const res = await apiGet<UsersResponse>(`/api/admin/users?q=${encodeURIComponent(q)}&limit=8`)
        setUserResults(res.users.filter((u) => u.role !== 'admin'))
      } catch {
        setUserResults([])
      } finally {
        setUserSearching(false)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [userSearch, tab])

  const active = useMemo(() => items.filter((s) => !s.expired && !s.hidden), [items])
  const history = useMemo(() => items.filter((s) => s.expired || s.hidden), [items])

  const filtered = useMemo(() => {
    const base = tab === 'active' ? active : history
    const q = search.trim().toLowerCase()
    if (!q) return base
    return base.filter(
      (s) =>
        s.author?.fullName?.toLowerCase().includes(q) ||
        (s.caption ?? '').toLowerCase().includes(q) ||
        (s.text ?? '').toLowerCase().includes(q),
    )
  }, [tab, active, history, search])

  const patch = async (body: Record<string, unknown>, successMsg: string) => {
    try {
      await apiJson('/api/admin/statuses', 'PATCH', body)
      toast.success(successMsg)
      await load()
      return true
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed.')
      return false
    }
  }

  const doDelete = async () => {
    if (!deleteTarget) return
    setBusyId(deleteTarget.id)
    try {
      await apiJson(`/api/admin/statuses?id=${deleteTarget.id}`, 'DELETE')
      toast.success('Status deleted.')
      setDeleteTarget(null)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete.')
    } finally {
      setBusyId(null)
    }
  }

  const doExtend = async () => {
    if (!extendTarget) return
    const hours = Number(extendHours)
    if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
      toast.error('Extension must be between 1 and 168 hours.')
      return
    }
    setBusyId(extendTarget.id)
    const okDone = await patch({ extend: { id: extendTarget.id, hours } }, 'Status expiry extended.')
    if (okDone) setExtendTarget(null)
    setBusyId(null)
  }

  const openViewers = async (s: AdminStatus) => {
    setViewersTarget(s)
    setViewers(null)
    try {
      const res = await apiGet<ViewersResponse>(`/api/admin/statuses?view=viewers&id=${s.id}`)
      setViewers(res.viewers ?? [])
    } catch {
      setViewers([])
    }
  }

  /** Mode setter — writes the real server-side setting (not just the UI). */
  const setMode = async (mode: 'all-members' | 'individual' | 'disabled') => {
    if (mode === publishingMode) return
    const prev = publishingMode
    setPublishingMode(mode) // optimistic
    const done = await patch(
      { settings: { publishingMode: mode } },
      mode === 'all-members'
        ? 'All members can now publish statuses.'
        : mode === 'individual'
          ? 'Selected-members mode enabled. Individual grants apply.'
          : 'Status publishing disabled for members.',
    )
    if (!done) setPublishingMode(prev)
  }

  const grantOrRevoke = async (userId: string, granted: boolean) => {
    setTogglingUser(userId)
    const done = await patch({ grant: { userId, granted } }, granted ? 'Publishing permission granted.' : 'Publishing permission revoked.')
    if (done) setUserResults((prev) => prev.filter((u) => u.id !== userId))
    setTogglingUser(null)
  }

  const TABS = [
    { id: 'active' as const, label: 'Active', count: active.length },
    { id: 'history' as const, label: 'Expired & hidden', count: history.length },
    { id: 'permissions' as const, label: 'Permissions', count: permitted.length },
  ]

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Status Management</h2>
          <p className="text-sm text-muted-foreground">Publish, moderate and control the 24-hour status system.</p>
        </div>
        <Button onClick={() => setPublisherOpen(true)} size="sm">
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Publish status
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Status sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
              tab === t.id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
            )}
          >
            {t.label}
            <span className={cn('rounded-full px-1.5 text-[10px] font-semibold tabular-nums', tab === t.id ? 'bg-primary-foreground/20' : 'bg-muted')}>
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {tab !== 'permissions' && (
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by author or content…"
            className="h-9 pl-9"
            aria-label="Search statuses"
          />
        </div>
      )}

      {/* Statuses list */}
      {tab !== 'permissions' ? (
        loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-xl" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {tab === 'active' ? 'No active statuses right now.' : 'No expired or hidden statuses yet.'}
          </div>
        ) : (
          <ul className="space-y-3">
            {filtered.map((s) => {
              const Icon = KIND_ICON[s.kind] ?? ImageIcon
              return (
                <li key={s.id} className="flex items-center gap-3 rounded-xl border bg-card p-3.5 shadow-sm">
                  {/* Thumb */}
                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                    {s.kind === 'image' && s.mediaUrl ? (
                       
                      <img src={s.mediaUrl} alt="" className="h-full w-full object-cover" />
                    ) : s.kind === 'text' ? (
                      <span className="flex h-full w-full items-center justify-center text-[10px] font-medium" style={{ backgroundColor: s.textBg ?? undefined }}>
                        <span className="line-clamp-3 px-1 text-white/90" dir="auto">{s.text?.slice(0, 60)}</span>
                      </span>
                    ) : (
                      <Icon className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                    )}
                  </div>
                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <UserAvatar name={s.author?.fullName ?? 'Unknown'} url={s.author?.avatarUrl ?? null} size="xs" />
                      <span className="text-sm font-semibold" dir="auto">{s.author?.fullName ?? 'Unknown user'}</span>
                      <Badge variant="secondary" className="h-5 gap-1 px-1.5 text-[10px] capitalize">
                        <Icon className="h-3 w-3" aria-hidden="true" />
                        {s.kind}
                      </Badge>
                      {s.hidden && <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">hidden</Badge>}
                      {s.expired && !s.hidden && <Badge variant="outline" className="h-5 px-1.5 text-[10px]">expired</Badge>}
                      {s.visibility === 'members' && <Badge variant="outline" className="h-5 px-1.5 text-[10px]">members</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs text-muted-foreground" dir="auto">
                      {s.caption || s.text || s.linkTitle || s.youtubeUrl || 'No caption'}
                    </p>
                    <p className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{timeAgo(s.createdAt)}</span>
                      <span>·</span>
                      <span className={cn('font-medium', expiredIn(s) < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400')}>
                        {expiredIn(s) < 0 ? 'expired' : `expires ${timeAgoIn(s.expiresAt)}`}
                      </span>
                      <span>·</span>
                      <button type="button" onClick={() => void openViewers(s)} className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        {s.viewsCount ?? 0} views
                      </button>
                    </p>
                  </div>
                  {/* Actions */}
                  <div className="flex shrink-0 items-center gap-1">
                    {!s.expired && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => {
                          setExtendTarget(s)
                          setExtendHours('24')
                        }}
                        aria-label="Extend expiry"
                        title="Extend expiry"
                      >
                        <Clock className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                    {s.hidden ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={busyId === s.id}
                        onClick={() => void patch({ restore: { id: s.id } }, 'Status restored.')}
                        aria-label="Restore"
                        title="Restore"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={busyId === s.id}
                        onClick={() => void patch({ hide: { id: s.id } }, 'Status hidden from the platform.')}
                        aria-label="Hide"
                        title="Hide (moderation)"
                      >
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      onClick={() => setDeleteTarget(s)}
                      aria-label="Delete"
                      title="Delete permanently"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )
      ) : (
        /* Permissions tab — three clearly-labelled groups (spec §9B):
           1) Global publishing access  2) Individual member permissions
           3) Permitted publishers. Switching the global mode never erases
           individual grants — they stay saved and reactivate when the
           mode returns to 'individual'. */
        <div className="space-y-5">
          {/* 1 — Global publishing access */}
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex items-center gap-2">
              <Globe2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <h3 className="text-sm font-semibold">1 · Global publishing access</h3>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Choose how members earn status publishing. Admins can always publish, regardless of the mode.
            </p>
            <div className="grid gap-2.5" role="radiogroup" aria-label="Global publishing mode">
              <ModeCard
                active={publishingMode === 'all-members'}
                title="Allow all users to publish statuses"
                description="Every eligible registered member can publish. New members automatically receive access — no individual grants needed. Blocked members are excluded."
                onClick={() => void setMode('all-members')}
              />
              <ModeCard
                active={publishingMode === 'individual'}
                title="Selected members only"
                description="The original system: only members you explicitly grant below can publish. Previously granted permissions remain saved and take effect again here."
                onClick={() => void setMode('individual')}
              />
              <ModeCard
                active={publishingMode === 'disabled'}
                title="Disabled — admins only"
                description="Nobody except admins can publish. Any existing individual grants stay stored and reactivate when you switch back."
                onClick={() => void setMode('disabled')}
              />
            </div>
            <p className={cn(
              'rounded-lg border p-3 text-xs leading-relaxed',
              publishingMode === 'all-members'
                ? 'border-emerald-500/25 bg-emerald-500/[0.05] text-emerald-700 dark:text-emerald-400'
                : 'bg-muted/50 text-muted-foreground',
            )}>
              {publishingMode === 'all-members'
                ? 'All website members can currently publish. Individual grants below are inactive in this mode but remain saved.'
                : publishingMode === 'individual'
                  ? 'All Website Members is OFF — only Selected Members (granted below) can publish.'
                  : 'Status publishing is disabled for members. Admins can still publish from the Active tab.'}
            </p>
          </section>

          {/* 2 — Individual member permissions */}
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <h3 className="text-sm font-semibold">2 · Individual member permissions</h3>
              </div>
              {publishingMode !== 'individual' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                  <Info className="h-3 w-3" aria-hidden="true" />
                  Inactive in this mode
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Grant or revoke publishing for individual members. Grants are stored permanently — they apply whenever the
              mode is “Selected members only”.
            </p>
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search members by name or username…"
                className="h-9 pl-9"
                aria-label="Search members"
              />
              {userSearching && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden="true" />}
            </div>
            {userResults.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {userResults.map((u) => (
                  <li key={u.id} className="flex items-center gap-2.5 p-2.5">
                    <UserAvatar name={u.fullName} url={u.avatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" dir="auto">{u.fullName}</p>
                      <p className="truncate text-xs text-muted-foreground">@{u.username}</p>
                    </div>
                    <Button size="sm" variant="outline" disabled={togglingUser === u.id} onClick={() => void grantOrRevoke(u.id, true)}>
                      Grant
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 3 — Permitted publishers */}
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <h3 className="text-sm font-semibold">3 · Permitted publishers ({permitted.length})</h3>
            </div>
            {publishingMode === 'individual' ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                These members can publish right now. Admin permissions are separate — admins always publish.
              </p>
            ) : (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Saved individual grants (currently inactive — the global mode decides). They reactivate when you switch
                to “Selected members only”.
              </p>
            )}
            {permitted.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                No individual grants saved yet.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {permitted.map((p) => (
                  <li key={p.userId} className="flex items-center gap-2.5 p-2.5">
                    <UserAvatar name={p.fullName} url={p.avatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" dir="auto">{p.fullName}</p>
                      <p className="truncate text-xs text-muted-foreground">@{p.username} · granted {timeAgo(p.grantedAt)}</p>
                    </div>
                    <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={togglingUser === p.userId} onClick={() => void grantOrRevoke(p.userId, false)}>
                      <Ban className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Publisher */}
      {publisherOpen && (
        <StatusPublisher
          open={publisherOpen}
          onClose={() => setPublisherOpen(false)}
          onPublished={() => void load()}
        />
      )}

      {/* Extend dialog */}
      <Dialog open={!!extendTarget} onOpenChange={(o) => !o && setExtendTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Extend status expiry</DialogTitle>
            <DialogDescription>
              Adds extra hours on top of the current expiry (max 7 days total window).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="extend-hours">Hours to add</Label>
            <Input
              id="extend-hours"
              type="number"
              min={1}
              max={168}
              value={extendHours}
              onChange={(e) => setExtendHours(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setExtendTarget(null)}>Cancel</Button>
            <Button onClick={() => void doExtend()} disabled={busyId === extendTarget?.id}>
              {busyId === extendTarget?.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              Extend
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this status?</DialogTitle>
            <DialogDescription>
              This permanently removes the status from everywhere. Media still referenced by posts is not deleted from storage.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void doDelete()} disabled={busyId === deleteTarget?.id}>
              {busyId === deleteTarget?.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Viewers dialog */}
      <Dialog open={!!viewersTarget} onOpenChange={(o) => !o && setViewersTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-4 w-4" aria-hidden="true" />
              Viewers ({viewers?.length ?? '…'})
            </DialogTitle>
            <DialogDescription>
              Unique views. Anonymous visitors are counted per browser — an approximate, privacy-conscious measure.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 overflow-y-auto">
            {viewers === null ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
              </div>
            ) : viewers.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No views yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {viewers.map((v, i) => (
                  <li key={`${v.at}-${i}`} className="flex items-center gap-2.5">
                    <UserAvatar name={v.name} url={v.avatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" dir="auto">
                        {v.name}
                        {v.anonymous && <span className="ml-1.5 text-xs font-normal text-muted-foreground">anonymous</span>}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">{timeAgo(v.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function expiredIn(s: { expiresAt: string }): number {
  return Date.parse(s.expiresAt) - Date.now()
}

function timeAgoIn(iso: string): string {
  const diff = Date.parse(iso) - Date.now()
  const h = Math.floor(Math.abs(diff) / 3_600_000)
  if (h < 1) return 'in <1h'
  if (h < 24) return `in ${h}h`
  return `in ${Math.floor(h / 24)}d`
}
