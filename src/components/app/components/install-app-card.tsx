
'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BadgeCheck, Download, Loader2, Smartphone, SquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  subscribeInstall,
  promptInstall,
  getInstallState,
  type InstallState,
} from '@/lib/pwa-install'
import { apiJson } from '@/lib/api-client'
import { cn } from '@/lib/utils'

/**
 * One-button PWA installation UI.
 *
 * Supported browsers open their native, user-confirmed install prompt from
 * this button. Browsers that do not expose an install API keep the same simple
 * button and receive a short, platform-specific explanation only after click.
 * A website cannot silently add itself to a device's Home Screen.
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

  useEffect(() => {
    if (state.status === 'available') {
      void apiJson('/api/pwa/events', 'POST', { event: 'prompt_available' }).catch(() => {})
    }
  }, [state.status])

  const track = (event: string) => {
    void apiJson('/api/pwa/events', 'POST', { event }).catch(() => {})
  }

  const onInstall = async () => {
    if (busy || state.status === 'installed') return

    track('button_clicked')
    setBusy(true)
    try {
      // promptInstall invokes the browser API before its first await, preserving
      // the transient user activation supplied by this real button click.
      const outcome = await promptInstall()
      if (outcome === 'accepted') {
        track('install_accepted')
        toast.success('Muxamil.co installation was accepted by your browser.')
        return
      }
      if (outcome === 'dismissed') {
        track('install_dismissed')
        toast('Installation was cancelled. You can try again whenever you are ready.')
        return
      }

      const platform = getInstallState().platform
      if (platform === 'ios-safari') {
        toast.info('Safari requires your confirmation from its Share menu before Muxamil.co can be added to your Home Screen.')
      } else if (platform === 'in-app-browser') {
        toast.info('Open Muxamil.co in Safari or Chrome to use the install button.')
      } else {
        toast.info('Your browser has not made an install prompt available yet. Try its Install app option.')
      }
    } catch {
      toast.error('Your browser could not start installation. Please try again.')
    } finally {
      setBusy(false)
    }
  }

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
          <p className="text-sm font-semibold">Muxamil.co Installed</p>
          <p className="text-xs text-muted-foreground">
            {state.installedJustNow
              ? 'Installed just now — launch it from your Home Screen.'
              : 'Open Muxamil.co any time from your Home Screen.'}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'mux-card-in relative overflow-hidden rounded-xl border border-violet-500/20 bg-card p-4 shadow-sm',
        compact && 'p-3.5',
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-violet-500/10 blur-3xl"
      />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center">
        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <PlatformIcon className="h-5 w-5" aria-hidden="true" />
          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <SquarePlus className="h-2.5 w-2.5" aria-hidden="true" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Install Muxamil.co</p>
          <p className="text-xs text-muted-foreground">
            Add quick, app-like access to your Home Screen.
          </p>
          {state.status === 'dismissed' && (
            <p className="mt-0.5 text-xs text-muted-foreground" role="status">
              Installation cancelled. You can install Muxamil.co whenever you want.
            </p>
          )}
        </div>
        <Button
          type="button"
          onClick={() => void onInstall()}
          disabled={busy || state.status === 'prompting'}
          className="mux-install-btn w-full shrink-0 gap-1.5 rounded-full border-0 bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 text-white shadow-lg shadow-violet-900/30 transition-all duration-200 hover:from-violet-500 hover:to-fuchsia-500 hover:shadow-violet-800/40 active:scale-[0.97] sm:w-auto"
        >
          {busy || state.status === 'prompting' ? (
            <Loader2 className="mux-dl-icon mr-1 h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="mux-dl-icon mr-1 h-4 w-4" aria-hidden="true" />
          )}
          {busy || state.status === 'prompting' ? 'Opening install…' : 'Install Muxamil.co'}
        </Button>
      </div>
    </div>
  )
}
