'use client'

import { useCallback, useEffect, useState } from 'react'
import { BellRing, CheckCircle2, X } from 'lucide-react'
import { apiGet, apiJson } from '@/lib/api-client'
import { cn } from '@/lib/utils'

type PushStatus = {
  publicKey: string | null
  persistenceReady: boolean
  subscribed: boolean
  devices: number
}

type PromptState = 'checking' | 'hidden' | 'permission' | 'finish' | 'enabled' | 'error'

const DISMISS_KEY = 'muxamil-push-onboarding-dismissed-v1'
const DISABLED_KEY = 'muxamil-push-disabled-v1'
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000

function applicationServerKey(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = window.atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/**
 * A small, authenticated one-tap prompt mounted in both the main app and Work
 * Hub. The browser's native permission dialog is requested only from the
 * explicit button click. Existing granted subscriptions are silently synced
 * back to the account's server-side device registry after login/deployments.
 */
export function PushNotificationOnboarding({ className, accountKey }: { className?: string; accountKey?: string }) {
  // Dismissal is per signed-in account, not global to the browser. This avoids
  // one person hiding the setup prompt for another person using the same device.
  const normalizedAccountKey = (accountKey || 'signed-in-account').trim().toLowerCase()
  const dismissKey = `${DISMISS_KEY}:${normalizedAccountKey}`
  const disabledKey = `${DISABLED_KEY}:${normalizedAccountKey}`
  const [state, setState] = useState<PromptState>('checking')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [dismissed, setDismissed] = useState(false)

  const inspectDevice = useCallback(async () => {
    if (typeof window === 'undefined') {
      setState('hidden')
      return
    }
    try {
      if (window.localStorage.getItem(disabledKey) === '1') {
        setState('hidden')
        return
      }
    } catch { /* proceed with server-side registration if storage is unavailable */ }
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setState('hidden')
      return
    }

    // A user who previously blocked permission cannot be re-prompted by a
    // website. Keep the in-app notification center available without directing
    // them through a browser-settings scavenger hunt.
    if (window.Notification.permission === 'denied') {
      setState('hidden')
      return
    }

    try {
      const server = await apiGet<PushStatus>('/api/push/vapid-key')
      setStatus(server)
      if (!server.publicKey || !server.persistenceReady) {
        setState('hidden')
        return
      }

      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()

      if (subscription && window.Notification.permission === 'granted') {
        // Idempotent upsert repairs the server mapping after an account switch,
        // data restore, deployment, or temporary subscription-store outage.
        await apiJson('/api/push/subscribe', 'POST', { subscription: subscription.toJSON() })
        setState('hidden')
        return
      }

      setState(window.Notification.permission === 'granted' ? 'finish' : 'permission')
    } catch {
      // Do not block page usage when push status or storage is temporarily down.
      setState('hidden')
    }
  }, [disabledKey])

  useEffect(() => {
    try {
      const dismissedAt = Number(window.localStorage.getItem(dismissKey) || 0)
      if (dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_MS) {
        setDismissed(true)
      }
    } catch {
      // Storage may be disabled; the prompt still works for this page view.
    }
    // Sync existing granted subscriptions even when the optional prompt was
    // dismissed earlier. Dismissal controls only the banner, never delivery.
    void inspectDevice()
  }, [dismissKey, inspectDevice])

  const enable = async () => {
    if (working) return
    setWorking(true)
    setError(null)
    try {
      try { window.localStorage.removeItem(disabledKey) } catch { /* optional preference */ }
      const current = status?.publicKey && status.persistenceReady
        ? status
        : await apiGet<PushStatus>('/api/push/vapid-key')
      setStatus(current)
      if (!current.publicKey || !current.persistenceReady) {
        throw new Error('Device alerts are temporarily unavailable. In-app notifications will continue to work.')
      }

      const permission = await window.Notification.requestPermission()
      if (permission !== 'granted') {
        setState('hidden')
        return
      }

      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      const existing = await registration.pushManager.getSubscription()
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(current.publicKey) as BufferSource,
      })
      await apiJson('/api/push/subscribe', 'POST', { subscription: subscription.toJSON() })
      setState('enabled')
      window.setTimeout(() => setState('hidden'), 4500)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enable important device alerts.')
      setState('error')
    } finally {
      setWorking(false)
    }
  }

  const dismiss = () => {
    setDismissed(true)
    setState('hidden')
    try { window.localStorage.setItem(dismissKey, String(Date.now())) } catch { /* ignore */ }
  }

  if (dismissed || state === 'checking' || state === 'hidden') return null

  if (state === 'enabled') {
    return (
      <div className={cn('flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300', className)} role="status">
        <CheckCircle2 className="h-4 w-4 shrink-0" /> Important device alerts are enabled on this device.
      </div>
    )
  }

  return (
    <section className={cn('flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/[0.045] p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-4', className)} aria-label="Enable important Muxamil notifications">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <BellRing className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Get important Muxamil alerts</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Messages, approvals, payment decisions and requests that need your attention. No routine post or video alerts.
          </p>
          {error && <p className="mt-1.5 text-xs text-destructive" role="alert">{error}</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:pl-3">
        <button type="button" onClick={dismiss} className="min-h-9 rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent">Not now</button>
        <button type="button" onClick={enable} disabled={working} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60">
          <BellRing className="h-4 w-4" />
          {working ? 'Enabling…' : state === 'finish' ? 'Finish enabling' : 'Enable important alerts'}
        </button>
        <button type="button" onClick={dismiss} aria-label="Dismiss notification setup" className="grid h-9 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent">
          <X className="h-4 w-4" />
        </button>
      </div>
    </section>
  )
}
