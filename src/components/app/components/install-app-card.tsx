'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  BadgeCheck, Chrome, Download, ExternalLink, Globe, Loader2, RefreshCw,
  Share, Smartphone, SquarePlus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  subscribeInstall, promptInstall, getInstallState,
  type InstallState, type InstallPlatform,
} from '@/lib/pwa-install'
import { apiJson } from '@/lib/api-client'
import { cn } from '@/lib/utils'

/**
 * Install Muxamil.co card (spec §25) — powered by the ONE centralized
 * install controller (src/lib/pwa-install.ts). Six accurate states; the
 * button only ever calls the controller, which opens the browser's NATIVE
 * install prompt. Platform guidance is honest: iOS gets the Share → Add to
 * Home Screen walkthrough; in-app browsers get open-in-browser guidance;
 * unavailable never pretends otherwise.
 *
 * Lightweight install analytics (spec §33) fire on: card displayed (once per
 * view), button clicked, prompt available, accepted, dismissed, installed,
 * already-installed.
 */

const PLATFORM_ICON: Record<InstallPlatform, typeof Smartphone> = {
  'ios-safari': Share,
  'in-app-browser': ExternalLink,
  'desktop-browser': Globe,
  standard: Smartphone,
}

export function InstallAppCard({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<InstallState>(() => getInstallState())
  const [busy, setBusy] = useState(false)
  const displayedRef = useRef(false)
  const reportedRef = useRef(false)

  useEffect(() => subscribeInstall(() => setState(getInstallState())), [])

  // Analytics — card displayed / already installed (once per mount).
  useEffect(() => {
    if (displayedRef.current) return
    displayedRef.current = true
    if (state.status === 'installed') return
    void apiJson('/api/pwa/events', 'POST', { event: 'card_displayed' }).catch(() => {})
  }, [state.status])

  useEffect(() => {
    if (reportedRef.current || state.status !== 'installed') return
    reportedRef.current = true
    void apiJson('/api/pwa/events', 'POST', { event: 'already_installed' }).catch(() => {})
  }, [state.status])

  const track = (event: string) => {
    void apiJson('/api/pwa/events', 'POST', { event }).catch(() => {})
  }

  const onInstall = async () => {
    if (busy) return
    track('button_clicked')
    setBusy(true)
    const outcome = await promptInstall()
    setBusy(false)
    if (outcome === 'accepted') {
      track('install_accepted')
      toast.success('Muxamil.co installed! Find it on your home screen.')
    } else if (outcome === 'dismissed') {
      track('install_dismissed')
      toast('Installation cancelled. You can install Muxamil.co whenever you want.')
    } else {
      toast.error('Installation is not available right now in this browser.')
    }
  }

  // Prompt-availability analytics (once, when it turns available).
  useEffect(() => {
    if (state.status === 'available') track('prompt_available')
  }, [state.status])

  // ---- STATE 5: installed ---------------------------------------------------
  if (state.status === 'installed') {
    return (
      <div
        className={cn(
          'mux-card-in flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5',
          compact && 'p-3',
        )}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <BadgeCheck className="mux-check-in h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            Muxamil.co Installed <span aria-hidden="true" className="mux-check-in">✓</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {state.installedJustNow ? 'Installed just now — launch it from your home screen.' : 'Open it any time from your home screen.'}
          </p>
        </div>
      </div>
    )
  }

  // ---- iOS Safari: honest Share → Add to Home Screen guidance --------------
  if (state.platform === 'ios-safari') {
    return (
      <div className={cn('mux-card-in overflow-hidden rounded-xl border bg-card p-4 shadow-sm', compact && 'p-3.5')}>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Install Muxamil.co</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Your website, right on your home screen — quick access with an app-like experience.
            </p>
            <ol className="mt-2.5 space-y-1.5 text-xs text-muted-foreground">
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold text-foreground">1</span>
                Tap the <Share className="mx-0.5 inline h-3.5 w-3.5" aria-hidden="true" /> <span className="font-medium text-foreground">Share</span> button in Safari&apos;s toolbar
              </li>
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold text-foreground">2</span>
                Scroll down and tap <span className="font-medium text-foreground">Add to Home Screen</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold text-foreground">3</span>
                Confirm <span className="font-medium text-foreground">Add</span> — Muxamil.co appears on your home screen
              </li>
            </ol>
          </div>
        </div>
      </div>
    )
  }

  // ---- In-app browser: open-in-browser guidance (never a fake button) ------
  if (state.platform === 'in-app-browser') {
    return (
      <div className={cn('mux-card-in overflow-hidden rounded-xl border bg-card p-4 shadow-sm', compact && 'p-3.5')}>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ExternalLink className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Install Muxamil.co</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              This in-app browser can&apos;t install apps. Open <span className="font-medium text-foreground">https://muxamil.co</span> in Chrome or Safari, then install it from there — one tap, quick access, app-like experience.
            </p>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Use your browser&apos;s <span className="font-medium">⋮ menu → Open in browser</span> to continue.
            </p>
          </div>
        </div>
      </div>
    )
  }

  const PlatformIcon = PLATFORM_ICON[state.platform]
  const showInstallButton =
    state.status === 'available' || state.status === 'dismissed' || state.status === 'prompting'
  return (
    <div className={cn('mux-card-in relative overflow-hidden rounded-xl border border-violet-500/20 bg-card p-4 shadow-sm', compact && 'p-3.5')}>
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-violet-500/10 blur-3xl" />
      <div className="relative flex flex-wrap items-center gap-3">
        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <PlatformIcon className="h-5 w-5" aria-hidden="true" />
          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <SquarePlus className="h-2.5 w-2.5" aria-hidden="true" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Install Muxamil.co</p>
          <p className="text-xs text-muted-foreground">
            One tap • Quick access • App-like experience
          </p>
          {state.status === 'dismissed' && (
            <p className="mt-0.5 text-xs text-muted-foreground" role="status">
              Installation cancelled. You can install Muxamil.co whenever you want.
            </p>
          )}
        </div>
        {showInstallButton ? (
          <Button
            onClick={() => void onInstall()}
            disabled={busy || state.status === 'prompting'}
            className="mux-install-btn mb-2 w-full shrink-0 gap-1.5 rounded-full border-0 bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 text-white shadow-lg shadow-violet-900/30 transition-all duration-200 hover:from-violet-500 hover:to-fuchsia-500 hover:shadow-violet-800/40 active:scale-[0.97] sm:mb-0 sm:w-auto"
          >
            {busy || state.status === 'prompting' ? (
              <Loader2 className="mux-dl-icon mr-1 h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="mux-dl-icon mr-1 h-4 w-4" aria-hidden="true" />
            )}
            {busy || state.status === 'prompting' ? 'Installing…' : 'Install Muxamil.co'}
          </Button>
        ) : (
          <div className="shrink-0 text-right">
            <p className="max-w-[180px] text-[11px] leading-tight text-muted-foreground">
              {state.unavailableReason}
            </p>
            {state.platform === 'desktop-browser' && (
              <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
                <Chrome className="h-3 w-3" aria-hidden="true" /> Chrome / Edge recommended
              </p>
            )}
            {state.status === 'unavailable' && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-1 h-7 px-2 text-[11px]"
                onClick={() => window.location.reload()}
              >
                <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
                Retry
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
