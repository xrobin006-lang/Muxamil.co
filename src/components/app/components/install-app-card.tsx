'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { BadgeCheck, Download, Share, Smartphone, SquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePwaInstall } from '@/hooks/use-pwa-install'
import { cn } from '@/lib/utils'

/**
 * Install Muxamil.co card (spec §6.3–§6.6).
 *
 * Compact, unobtrusive Dashboard card + a Settings-row variant:
 *   • Browser eligible (beforeinstallprompt) → real Install button that
 *     triggers the NATIVE prompt; outcome states reflect the actual result.
 *   • iOS Safari → honest instructions (Share → Add to Home Screen), never
 *     a fake install button.
 *   • Already installed → "Installed" state, no repeated asking.
 *   • Desktop browsers without any install support → a brief guidance line.
 */
export function InstallAppCard({ compact = false }: { compact?: boolean }) {
  const { canInstall, isInstalled, isIOS, installedJustNow, promptInstall } = usePwaInstall()
  const [installing, setInstalling] = useState(false)

  const onInstall = async () => {
    setInstalling(true)
    const outcome = await promptInstall()
    setInstalling(false)
    if (outcome === 'accepted') {
      toast.success('Muxamil.co installed! Find it on your home screen.')
    } else if (outcome === 'dismissed') {
      toast('Install cancelled — you can install anytime from this card.')
    } else {
      toast.error('Installation is not available right now in this browser.')
    }
  }

  if (isInstalled) {
    return (
      <div className={cn('flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5', compact && 'p-3')}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <BadgeCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold">Muxamil.co is installed</p>
          <p className="text-xs text-muted-foreground">
            {installedJustNow ? 'Installed just now — launch it from your home screen.' : 'Open it any time from your home screen.'}
          </p>
        </div>
      </div>
    )
  }

  if (isIOS) {
    return (
      <div className={cn('overflow-hidden rounded-xl border bg-card p-4 shadow-sm', compact && 'p-3.5')}>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Install Muxamil.co</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Add Muxamil.co to your home screen for quick and convenient access.
            </p>
            {/* iOS instructions (spec §6.5) */}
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

  return (
    <div className={cn('overflow-hidden rounded-xl border bg-card p-4 shadow-sm', compact && 'p-3.5')}>
      <div className="flex items-center gap-3">
        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Smartphone className="h-5 w-5" aria-hidden="true" />
          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <SquarePlus className="h-2.5 w-2.5" aria-hidden="true" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Install Muxamil.co</p>
          <p className="text-xs text-muted-foreground">
            Add Muxamil.co to your home screen for quick and convenient access.
          </p>
        </div>
        {canInstall ? (
          <Button size="sm" onClick={() => void onInstall()} disabled={installing} className="shrink-0">
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {installing ? 'Installing…' : 'Install'}
          </Button>
        ) : (
          <span className="shrink-0 text-right text-[11px] leading-tight text-muted-foreground">
            Use your browser menu →
            <br />
            Install app / Add to Home screen
          </span>
        )}
      </div>
    </div>
  )
}
