'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  ExternalLink,
  Link2,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { UserAvatar } from './user-avatar'
import { VerifiedBadge } from './verified-badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import { apiJson } from '@/lib/api-client'
import { timeAgo } from '@/lib/pkt'
import { cn } from '@/lib/utils'
import { BidiText } from './bidi-text'
import type { StatusGroupDTO, StatusItemDTO, StatusViewerDTO } from '@/lib/types'
import { parseYouTubeUrl } from '@/lib/youtube'

/**
 * Full-screen WhatsApp-style status viewer (spec §4.5).
 *
 * Features: progress indicators per item, automatic advance (images/text
 * 5s, videos follow their own duration, YouTube items wait for the user —
 * never auto-skipped in a way that blocks the player controls), pause /
 * resume, prev / next navigation, mute toggle, caption display, viewer list
 * for the owner/admin. Fully responsive + keyboard accessible.
 */

const IMAGE_DURATION_MS = 5000
const TEXT_DURATION_MS = 6000

type Props = {
  groups: StatusGroupDTO[]
  startGroupIndex: number
  /** Item index inside the start group to open at (first unseen). */
  startItem?: number
  open: boolean
  onClose: () => void
  /** Owner/admin: show the "eye" viewer-list button on own statuses. */
  onOpenViewers?: (statusId: string) => Promise<StatusViewerDTO[]>
}

export function StatusViewer({ groups, startGroupIndex, startItem = 0, open, onClose, onOpenViewers }: Props) {
  const [groupIndex, setGroupIndex] = useState(startGroupIndex)
  const [itemIndex, setItemIndex] = useState(startItem)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(true)
  const [progressKey, setProgressKey] = useState(0)
  const [viewers, setViewers] = useState<StatusViewerDTO[] | null>(null)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const timerRef = useRef<number | null>(null)
  const advanceRef = useRef<(() => void) | null>(null)
  const viewerIdRef = useRef<string | null>(null)

  const group = groups[groupIndex]
  const item: StatusItemDTO | null = group?.items[itemIndex] ?? null

  // Anonymous visitor id (same convention as the status row) for view pings.
  useEffect(() => {
    if (viewerIdRef.current) return
    try {
      let id = window.localStorage.getItem('mux-visitor-id')
      if (!id) {
        id = crypto.randomUUID().replace(/-/g, '').slice(0, 24)
        window.localStorage.setItem('mux-visitor-id', id)
      }
      viewerIdRef.current = id
    } catch {
      /* private mode */
    }
  }, [])

  const recordView = useCallback((statusId: string) => {
    void fetch(`/api/statuses/${statusId}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': (document.cookie.match(/(?:^|;\s*)commhub_csrf=([^;]+)/)?.[1] ?? ''),
        'X-Mux-Visitor': viewerIdRef.current ?? '',
      },
    }).catch(() => {})
  }, [])

  // Advance logic ----------------------------------------------------------------
  const next = useCallback(() => {
    if (!group) return
    if (itemIndex < group.items.length - 1) {
      setItemIndex((i) => i + 1)
    } else if (groupIndex < groups.length - 1) {
      setGroupIndex((g) => g + 1)
      setItemIndex(0)
    } else {
      onClose()
    }
  }, [group, groupIndex, groups.length, itemIndex, onClose])

  const prev = useCallback(() => {
    if (itemIndex > 0) {
      setItemIndex((i) => i - 1)
    } else if (groupIndex > 0) {
      setGroupIndex((g) => g - 1)
      setItemIndex((gIdx) => Math.max(0, (groups[groupIndex - 1]?.items.length ?? 1) - 1))
    }
  }, [groupIndex, groups, itemIndex])

  // Keep the advance callback reachable from timers without re-binding.
  useEffect(() => {
    advanceRef.current = next
  }, [next])

  // View ping + transient resets when the position changes. The state resets
  // are keyed off `position` (derived during navigation) so the effect only
  // runs when the user actually moves — and the ref guard keeps them from
  // firing twice for the same position.
  const position = `${groupIndex}:${itemIndex}`
  const lastPositionRef = useRef(position)
  useEffect(() => {
    if (lastPositionRef.current !== position) {
      lastPositionRef.current = position
      setPaused(false)
      setProgressKey((k) => k + 1)
      setViewers(null)
    }
    if (item) recordView(item.id)
  }, [position, item, recordView])

  // Auto-advance timer for image / text / link statuses.
  useEffect(() => {
    if (!open || !item || paused) return
    if (item.kind === 'video' || item.kind === 'youtube') return // driven by playback
    const ms = item.kind === 'text' ? TEXT_DURATION_MS : IMAGE_DURATION_MS
    timerRef.current = window.setTimeout(() => advanceRef.current?.(), ms)
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [open, item, paused, progressKey])

  // Video element handlers (uploaded video statuses).
  const onVideoTimeUpdate = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const el = e.currentTarget
    if (el.duration > 0) {
      // Progress bar follows actual playback.
      el.style.setProperty('--vid-progress', `${(el.currentTime / el.duration) * 100}%`)
    }
  }

  // Keyboard navigation.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') prev()
      else if (e.key === 'Escape') onClose()
      else if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, next, prev, onClose])

  // Pause → also pause the video element.
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    if (paused) el.pause()
    else void el.play().catch(() => {})
  }, [paused, itemIndex, groupIndex])

  const youtube = useMemo(() => (item?.kind === 'youtube' && item.youtubeUrl ? parseYouTubeUrl(item.youtubeUrl) : null), [item])

  if (!group || !item) return null

  const showViewersButton = group.items[itemIndex]?.viewsCount !== undefined && group.items[itemIndex]?.viewsCount !== null

  const openViewers = async () => {
    if (!onOpenViewers) return
    setViewers(await onOpenViewers(item.id))
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-none min-h-screen w-full max-w-none gap-0 overflow-hidden border-none bg-black p-0 sm:min-h-0 sm:rounded-2xl"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogTitle className="sr-only">Status from {group.author.fullName}</DialogTitle>
        {/* Top bar: author, time, controls */}
        <div className="absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/80 to-transparent px-3 pb-8 pt-3 sm:px-4">
          {/* Progress bars */}
          <div className="flex gap-1" aria-hidden="true">
            {group.items.map((s, i) => {
              const seen = i < itemIndex
              const active = i === itemIndex
              return (
                <div key={s.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25">
                  {seen && <div className="h-full w-full bg-white" />}
                  {active && (
                    <>
                      {s.kind === 'video' ? (
                        <div
                          className="h-full bg-white video-progress-fill"
                          style={{ width: 'var(--vid-progress, 0%)' }}
                        />
                      ) : s.kind === 'youtube' ? (
                        <div className="h-full w-full bg-white/70" />
                      ) : (
                        <div
                          key={progressKey}
                          className={cn('status-progress-bar h-full bg-white', paused && '[animation-play-state:paused]')}
                          style={{ animationDuration: `${s.kind === 'text' ? TEXT_DURATION_MS : IMAGE_DURATION_MS}ms` }}
                        />
                      )}
                    </>
                  )}
                </div>
              )
            })}
          </div>
          {/* Author row */}
          <div className="mt-3 flex items-center gap-2.5">
            <UserAvatar name={group.author.fullName} url={group.author.avatarUrl} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="truncate text-sm font-semibold text-white" dir="auto">
                  {group.author.fullName}
                </span>
                {group.author.isVerified && <VerifiedBadge className="shrink-0" />}
              </div>
              <span className="text-xs text-white/70">{timeAgo(item.createdAt)}</span>
            </div>
            {/* Controls */}
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="rounded-full p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Resume' : 'Pause'}
              className="rounded-full p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
            {showViewersButton && onOpenViewers && (
              <button
                type="button"
                onClick={() => void openViewers()}
                aria-label="Viewers"
                className="flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white"
              >
                <Eye className="h-4 w-4" />
                <span className="tabular-nums">{group.items[itemIndex]?.viewsCount ?? 0}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Tap zones (prev/next) — invisible, cover left/right thirds */}
        <div className="absolute inset-y-0 left-0 z-20 w-1/3" onClick={prev} aria-hidden="true" />
        <div className="absolute inset-y-0 right-0 z-20 w-1/3" onClick={next} aria-hidden="true" />
        {/* Center pause zone */}
        <div
          className="absolute inset-y-0 left-1/3 right-1/3 z-10"
          onClick={() => setPaused((p) => !p)}
          aria-hidden="true"
        />

        {/* Media stage */}
        <div className="relative flex h-[100dvh] w-full items-center justify-center bg-black sm:h-[80vh] sm:max-w-2xl sm:rounded-2xl">
          {item.kind === 'image' && item.mediaUrl && (
             
            <img
              src={item.mediaUrl}
              alt={item.caption || 'Status image'}
              className="max-h-full max-w-full object-contain"
              draggable={false}
            />
          )}

          {item.kind === 'video' && item.mediaUrl && (
            <video
              ref={videoRef}
              key={item.id}
              src={item.mediaUrl}
              className="max-h-full max-w-full object-contain"
              autoPlay
              playsInline
              muted={muted}
              controls={false}
              onTimeUpdate={onVideoTimeUpdate}
              onEnded={next}
              onPause={() => setPaused(true)}
              onPlay={() => setPaused(false)}
            />
          )}

          {item.kind === 'youtube' && youtube && (
            <div className="relative isolate aspect-video w-full min-w-0 overflow-hidden">
              <iframe
                key={item.id}
                src={`${youtube.embedUrl}${muted ? '&mute=1' : ''}`}
                title={item.caption || 'YouTube status'}
                className="absolute inset-0 block h-full w-full border-0"
                allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
          )}

          {item.kind === 'text' && (
            <div
              className="flex h-full w-full items-center justify-center p-8 text-center"
              style={{ backgroundColor: item.textBg || '#0f172a' }}
            >
              <BidiText
                as="p"
                className={cn(
                  'max-w-lg whitespace-pre-wrap text-xl font-semibold leading-relaxed sm:text-2xl',
                  item.textBg ? 'text-white' : 'text-white',
                )}
                style={{ textAlign: item.textAlign || 'center' }}
                text={item.text ?? ''}
              />
            </div>
          )}

          {item.kind === 'link' && item.linkUrl && (
            <div className="flex h-full w-full items-center justify-center p-6">
              <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10">
                  <Link2 className="h-6 w-6 text-white" />
                </div>
                <BidiText
                  as="h3"
                  className="mt-4 line-clamp-2 text-lg font-semibold text-white"
                  text={item.linkTitle || 'Shared link'}
                />
                {item.linkDesc && (
                  <BidiText
                    as="p"
                    className="mt-1.5 line-clamp-3 text-sm text-white/70"
                    text={item.linkDesc}
                  />
                )}
                <a
                  href={item.linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black transition hover:bg-white/90"
                >
                  Open link
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          )}

          {/* Desktop arrows */}
          <button
            type="button"
            onClick={prev}
            aria-label="Previous status"
            className="absolute left-2 top-1/2 z-30 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition hover:bg-black/60 sm:flex"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Next status"
            className="absolute right-2 top-1/2 z-30 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition hover:bg-black/60 sm:flex"
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          {/* Caption */}
          {item.caption && item.kind !== 'text' && (
            <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 to-transparent p-4 pt-12">
              <BidiText
                as="p"
                className="mx-auto max-w-xl whitespace-pre-wrap text-center text-sm text-white"
                style={{ textAlign: "center" }}
                text={item.caption}
              />
            </div>
          )}

          {/* Viewer list drawer (owner/admin) */}
          {viewers && (
            <div className="absolute bottom-0 left-0 right-0 z-40 max-h-[45%] overflow-y-auto rounded-t-2xl border-t border-white/10 bg-neutral-950/95 p-4 backdrop-blur">
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-sm font-semibold text-white">Viewers ({viewers.length})</h4>
                <button
                  type="button"
                  onClick={() => setViewers(null)}
                  aria-label="Close viewers"
                  className="rounded-full p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="space-y-2.5">
                {viewers.length === 0 && (
                  <li className="py-2 text-sm text-white/60">No views yet. Views appear once someone opens this status.</li>
                )}
                {viewers.map((v, i) => (
                  <li key={`${v.at}-${i}`} className="flex items-center gap-2.5">
                    <UserAvatar name={v.name} url={v.avatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white" dir="auto">
                        {v.name}
                        {v.anonymous && <span className="ml-1.5 text-xs font-normal text-white/50">anonymous visitor</span>}
                      </p>
                    </div>
                    <span className="text-xs text-white/50">{timeAgo(v.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
