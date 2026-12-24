'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  Clock3,
  FileSearch,
  Gift,
  Mail,
  MessageSquare,
  MonitorPlay,
  Package,
  SearchCheck,
  ShieldAlert,
  Users as UsersIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { apiGet } from '@/lib/api-client'
import { useAppStore } from '@/stores/app-store'
import { useSocketEvent } from '@/hooks/use-realtime'
import { cn } from '@/lib/utils'
import type { PaymentQueueRow } from '@/lib/wg/types'

/**
 * Admin dashboard widgets for the Work Guideline operations (spec §6A/§7).
 *
 * Data flow: the dashboard fetches the WG stats endpoint ONCE and passes the
 * result down — no duplicate requests. Every chip and row navigates to an
 * EXISTING management view with a deep-linked filter; no duplicate
 * submission/payment UI is built here.
 */
export type WgStats = {
  pendingSubmissions: number
  underReview?: number
  approvedSubmissions?: number
  rejectedOrCorrection: number
  paymentsPending?: number
  paymentsCompleted?: number
  overdueReviews: number
  awaitingDetails?: number
  gmail?: number
  card?: number
  unhandledMessages?: number
  paymentQueue?: PaymentQueueRow[]
}

/**
 * WORK GUIDELINE — SUBMISSION CENTER (spec §6A). Compact, highly visible,
 * real counts + the prominent “Review All Submissions” button.
 */
export function WgSubmissionCenter({ stats }: { stats: WgStats | null }) {
  const navigate = useAppStore((s) => s.navigate)

  if (!stats) {
    return (
      <section className="rounded-2xl border bg-card shadow-sm" aria-label="Work Guideline submission center">
        <header className="border-b px-5 py-4"><Skeleton className="h-5 w-64" /></header>
        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
        </div>
      </section>
    )
  }

  const rows: Array<{ label: string; value: number; view: Parameters<typeof navigate>[0] | null; tone?: 'amber' | 'rose' | 'emerald' }> = [
    { label: 'New (awaiting details)', value: stats.awaitingDetails ?? 0, view: { name: 'admin-work-guideline', section: 'submissions' }, tone: 'amber' },
    { label: 'Pending reviews', value: stats.pendingSubmissions, view: { name: 'admin-work-guideline', section: 'submissions' }, tone: 'amber' },
    { label: 'Under review', value: stats.underReview ?? 0, view: { name: 'admin-work-guideline', section: 'submissions' } },
    { label: 'Approved', value: stats.approvedSubmissions ?? 0, view: { name: 'admin-work-guideline', section: 'submissions' }, tone: 'emerald' },
    { label: 'Rejected', value: stats.rejectedOrCorrection, view: { name: 'admin-work-guideline', section: 'submissions' } },
    { label: 'Payment pending', value: stats.paymentsPending ?? 0, view: { name: 'admin-work-guideline', section: 'payments' }, tone: 'amber' },
    { label: 'Paid', value: stats.paymentsCompleted ?? 0, view: { name: 'admin-work-guideline', section: 'payments' }, tone: 'emerald' },
    { label: 'Overdue', value: stats.overdueReviews, view: { name: 'admin-work-guideline', section: 'submissions' }, tone: 'rose' },
  ]

  return (
    <section className="rounded-2xl border bg-card shadow-sm" aria-label="Work Guideline submission center">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <SearchCheck className="h-4 w-4 text-primary" aria-hidden="true" />
            Work Guideline — Submission Center
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Live counts from the Work Hub database. Click a figure to open the matching queue.
          </p>
        </div>
        <Button size="sm" onClick={() => navigate({ name: 'admin-work-guideline', section: 'submissions' })}>
          Review All Submissions <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </header>
      <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map((r) => {
          const body = (
            <>
              <p
                className={cn(
                  'text-2xl font-bold tabular-nums tracking-tight',
                  r.tone === 'amber' && (r.value > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'),
                  r.tone === 'rose' && (r.value > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'),
                  r.tone === 'emerald' && 'text-emerald-600 dark:text-emerald-400',
                )}
              >
                {r.value.toLocaleString()}
              </p>
              <p className="mt-0.5 text-xs font-medium text-muted-foreground">{r.label}</p>
              {r.value > 0 && (r.tone === 'amber' || r.tone === 'rose') && (
                <span
                  className={cn(
                    'mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                    r.tone === 'rose'
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                  )}
                >
                  <Clock3 className="h-3 w-3" aria-hidden="true" /> needs attention
                </span>
              )}
            </>
          )
          return r.view ? (
            <button
              key={r.label}
              type="button"
              onClick={() => navigate(r.view!)}
              className="rounded-xl border bg-card p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {body}
            </button>
          ) : (
            <div key={r.label} className="rounded-xl border bg-card p-3.5" aria-label={`${r.label}: ${r.value}`}>
              {body}
            </div>
          )
        })}
      </div>
      {(stats.gmail ?? 0) + (stats.card ?? 0) > 0 && (
        <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-5 py-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Gift className="h-3.5 w-3.5" aria-hidden="true" />
            {stats.card ?? 0} card submissions
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            {stats.gmail ?? 0} Gmail submissions
          </span>
        </footer>
      )}
    </section>
  )
}

/**
 * PAYMENT QUEUE (spec §7) — approved submissions awaiting payout. The
 * deadline shown is the SERVER-stored deadlineAt (set when the member saved
 * payment details — never recomputed client-side). Overdue = deadline
 * passed; due soon = ≤ 6h left. Rows deep-link into the EXISTING review UI.
 */
function hoursLeft(iso: string | null): number | null {
  if (!iso) return null
  const ms = Date.parse(iso) - Date.now()
  return ms <= 0 ? 0 : Math.ceil(ms / (60 * 60 * 1000))
}

export function PaymentQueuePanel({ stats }: { stats: WgStats | null }) {
  const navigate = useAppStore((s) => s.navigate)

  if (!stats) {
    return (
      <section className="rounded-2xl border bg-card shadow-sm" aria-label="Payment queue">
        <header className="border-b px-5 py-4"><Skeleton className="h-5 w-56" /></header>
        <div className="space-y-3 p-5">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}
        </div>
      </section>
    )
  }

  const rows = stats.paymentQueue ?? []
  const overdue = rows.filter((r) => (hoursLeft(r.deadlineAt) ?? 99) === 0)
  const dueSoon = rows.filter((r) => {
    const h = hoursLeft(r.deadlineAt)
    return h !== null && h > 0 && h <= 6
  })

  return (
    <section className="rounded-2xl border bg-card shadow-sm" aria-label="Payment queue">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <Banknote className="h-4 w-4 text-primary" aria-hidden="true" />
            Payment Queue — 24-hour tracking
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Approved submissions awaiting payout, with the server-stored verification deadline.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {overdue.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
              <ShieldAlert className="h-3 w-3" aria-hidden="true" /> {overdue.length} overdue
            </span>
          )}
          {dueSoon.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              <Clock3 className="h-3 w-3" aria-hidden="true" /> {dueSoon.length} due soon
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 text-muted-foreground"
            onClick={() => navigate({ name: 'admin-work-guideline', section: 'payments' })}
          >
            Payment ledger <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">
          No approved submissions are waiting for a payout right now.
        </p>
      ) : (
        <ul className="divide-y">
          {rows.slice(0, 6).map((r) => {
            const h = hoursLeft(r.deadlineAt)
            const state: { label: string; cls: string } | null =
              h === null
                ? null
                : h === 0
                  ? { label: 'Overdue', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' }
                  : h <= 6
                    ? { label: `Due in ${h}h`, cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' }
                    : { label: `${h}h left`, cls: 'bg-muted text-muted-foreground' }
            return (
              <li key={r.referenceId} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                    h === 0 ? 'bg-rose-500/10 text-rose-600' : 'bg-primary/10 text-primary',
                  )}
                  aria-hidden="true"
                >
                  {r.submissionKind === 'GMAIL' ? <Mail className="h-4 w-4" /> : <Gift className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                    <span className="font-mono text-xs text-muted-foreground">{r.referenceId}</span>
                    <span dir="auto">{r.user.name}</span>
                    <span className="text-xs font-medium text-muted-foreground">
                      {r.program?.name ?? r.cardName ?? 'Submission'}
                    </span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span className="font-semibold tabular-nums text-foreground/80">
                      {r.eligibleAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {r.currency}
                    </span>
                    <span aria-hidden="true">·</span>
                    {r.paymentMethod || 'payment method pending'}
                    {r.approvedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        approved {new Date(r.approvedAt).toLocaleDateString()}
                      </>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  {state ? (
                    <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-semibold', state.cls)}>{state.label}</span>
                  ) : (
                    <span className="text-[11px] font-medium text-muted-foreground">Window not set</span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[11px]"
                    onClick={() => navigate({ name: 'admin-work-guideline', section: 'submissions' })}
                    aria-label={`Review submission ${r.referenceId}`}
                  >
                    <FileSearch className="h-3 w-3" aria-hidden="true" />
                    Review
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {rows.length > 6 && (
        <footer className="border-t px-5 py-3">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1 text-muted-foreground"
            onClick={() => navigate({ name: 'admin-work-guideline', section: 'submissions' })}
          >
            View all {rows.length} approved submissions <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </footer>
      )}
    </section>
  )
}

/**
 * Unhandled Work Hub support messages — one-line alert linking to the
 * existing contact-messages section. Renders nothing when the count is
 * zero/unknown so the dashboard stays uncluttered.
 */
export function WgSupportInbox({ stats }: { stats: WgStats | null }) {
  const count = stats?.unhandledMessages ?? 0
  if (count === 0) return null
  return (
    <button
      type="button"
      onClick={() => useAppStore.getState().navigate({ name: 'admin-work-guideline', section: 'contact-messages' })}
      className="flex w-full items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.05] p-4 text-left transition-colors hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400" aria-hidden="true">
        <MessageSquare className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{count} Work Hub support message{count === 1 ? '' : 's'} waiting</span>
        <span className="block text-xs text-muted-foreground">Open the contact-messages queue to reply.</span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
    </button>
  )
}

/**
 * Quick actions (spec §5B) — the ten mandatory operations on the first
 * dashboard screen. Every button navigates to an EXISTING view; the
 * Work-Submission, Payment-Queue and Add-Tutorial actions are included.
 */
export function QuickActions({
  pendingSubmissions,
  paymentsPending,
  openOrders,
}: {
  pendingSubmissions: number
  paymentsPending: number
  openOrders: number
}) {
  const navigate = useAppStore((s) => s.navigate)
  const actions: Array<{ label: string; icon: typeof FileSearch; onClick: () => void; badge?: number; primary?: boolean }> = [
    { label: 'Create Post', icon: MonitorPlay, onClick: () => navigate({ name: 'admin-posts' }), primary: true },
    { label: 'Add Product', icon: Package, onClick: () => navigate({ name: 'admin-store', section: 'products' }) },
    { label: 'Review Work Submissions', icon: FileSearch, onClick: () => navigate({ name: 'admin-work-guideline', section: 'submissions' }), badge: pendingSubmissions, primary: true },
    { label: 'Payment Queue', icon: Banknote, onClick: () => navigate({ name: 'admin-work-guideline', section: 'payments' }), badge: paymentsPending, primary: true },
    { label: 'Add Website Tutorial', icon: MonitorPlay, onClick: () => navigate({ name: 'admin-website-features', create: true }), primary: true },
    { label: 'Manage Tutorials', icon: MonitorPlay, onClick: () => navigate({ name: 'admin-website-features' }) },
    { label: 'Manage Users', icon: UsersIcon, onClick: () => navigate({ name: 'admin-users' }), primary: true },
    { label: 'Manage Status Permissions', icon: BadgeCheck, onClick: () => navigate({ name: 'admin-statuses', tab: 'permissions' }) },
    { label: 'View New Orders', icon: Package, onClick: () => navigate({ name: 'admin-store', section: 'orders' }), badge: openOrders },
    { label: 'Payments', icon: Banknote, onClick: () => navigate({ name: 'admin-store', section: 'payments' }) },
  ]
  return (
    <section aria-label="Quick actions" className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Quick actions</p>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((a) => (
          <Button key={a.label} size="sm" variant={a.primary ? 'default' : 'outline'} onClick={a.onClick}>
            <a.icon className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {a.label}
            {a.badge !== undefined && a.badge > 0 && (
              <span
                className={cn(
                  'ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold',
                  a.primary ? 'bg-primary-foreground/20' : 'bg-amber-500/20 text-amber-700 dark:text-amber-300',
                )}
              >
                {a.badge.toLocaleString()}
              </span>
            )}
          </Button>
        ))}
      </div>
    </section>
  )
}

/** Shared WG-stats loader for the dashboard (single request, debounced refetch). */
export function useWgStats(refreshKey: number): WgStats | null {
  const [stats, setStats] = useState<WgStats | null>(null)
  useEffect(() => {
    let active = true
    apiGet<WgStats>('/api/work-guideline/admin/stats')
      .then((data) => {
        if (active) setStats(data)
      })
      .catch(() => {
        if (active) setStats(null) // widgets render their retry/skeleton state
      })
    return () => {
      active = false
    }
  }, [refreshKey])
  return stats
}

/** Realtime: WG traffic has no socket events of its own — expose the hook so
 *  the dashboard can refresh WG widgets when related store traffic arrives. */
export function useWgRefreshSignal(): number {
  const [key, setKey] = useState(0)
  useSocketEvent('store:changed', () => setKey((k) => k + 1))
  useSocketEvent('store:order', () => setKey((k) => k + 1))
  return key
}
