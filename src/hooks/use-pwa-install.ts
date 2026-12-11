'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * PWA install support (spec Part 6).
 *
 * - Captures beforeinstallprompt (Chrome/Edge/Android; Safari desktop 17+)
 *   and only exposes Install when the browser confirms eligibility.
 * - Never claims installation before the native prompt resolves; the UI
 *   reflects accepted / dismissed outcomes.
 * - Detects the already-installed state (appinstalled event + standalone
 *   display-mode) and stops asking.
 * - iOS Safari (no native prompt API): exposes platform detection so callers
 *   can show the Share → Add to Home Screen instructions instead of a fake
 *   install button.
 */

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type PwaInstallState = {
  /** The browser fired beforeinstallprompt — a native install is possible. */
  canInstall: boolean
  /** Running as an installed app (standalone display). */
  isInstalled: boolean
  /** iOS Safari / iOS browsers — need manual Add to Home Screen instructions. */
  isIOS: boolean
  /** Install finished successfully (confirmed by the browser). */
  installedJustNow: boolean
  /** Native prompt result of the last attempt. */
  lastOutcome: 'accepted' | 'dismissed' | null
  /** Triggers the native prompt (only when canInstall). */
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
}

export function usePwaInstall(): PwaInstallState {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  // Platform facts are browser-only and constant per session — computed once
  // via lazy initializers (SSR-safe defaults) instead of sync setState in an
  // effect body.
  const [isIOS] = useState(() => {
    if (typeof window === 'undefined') return false
    const ua = window.navigator.userAgent
    return (
      /iPad|iPhone|iPod/.test(ua) ||
      (ua.includes('Macintosh') && 'ontouchend' in document)
    )
  })
  const [isInstalled, setIsInstalled] = useState(() => {
    if (typeof window === 'undefined') return false
    // Installed = standalone display-mode (covers all launch paths).
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      // iOS Safari homescreen apps
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    )
  })
  const [installedJustNow, setInstalledJustNow] = useState(false)
  const [lastOutcome, setLastOutcome] = useState<'accepted' | 'dismissed' | null>(null)

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      // Prevent the browser's own mini-prompt; we show our card's button and
      // call prompt() after a user interaction, as required.
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalledJustNow(true)
      setIsInstalled(true)
      setDeferred(null)
      // The "Installed" note stays until the card unmounts.
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferred) return 'unavailable'
    try {
      await deferred.prompt()
      const choice = await deferred.userChoice
      setLastOutcome(choice.outcome)
      setDeferred(null) // one-shot per event
      return choice.outcome
    } catch {
      return 'unavailable'
    }
  }, [deferred])

  return {
    canInstall: !!deferred && !isInstalled,
    isInstalled,
    isIOS,
    installedJustNow,
    lastOutcome,
    promptInstall,
  }
}
