'use client'

import { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff, BellRing, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiGet, apiJson } from '@/lib/api-client'

type PushStatusResponse = {
  publicKey: string | null
  persistenceReady: boolean
  subscribed: boolean
  devices: number
}

type CardState = 'loading' | 'unsupported' | 'unavailable' | 'denied' | 'ready' | 'enabled' | 'error'

function decodeApplicationServerKey(value: string): Uint8Array {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index)
  return bytes
}

/**
 * One-click, user-initiated Web Push setup shared by CommHub and Work Hub.
 * The browser's permission prompt is only opened from the Enable button;
 * merely visiting Notifications never prompts or subscribes a user.
 */
export function PushNotificationsCard() {
  const [state, setState] = useState<CardState>('loading')
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      setState('unsupported')
      return
    }

    try {
      const data = await apiGet<PushStatusResponse>('/api/push/vapid-key')
      setPublicKey(data.publicKey)
      if (!data.persistenceReady || !data.publicKey) {
        setState('unavailable')
        return
      }
      if (Notification.permission === 'denied') {
        setState('denied')
        return
      }

      const registration = await navigator.serviceWorker.getRegistration('/')
      const existing = await registration?.pushManager.getSubscription()
      if (existing) {
        // Bind an already-authorized device subscription to the currently
        // signed-in Muxamil account. This also repairs a previous interrupted
        // subscription request without showing another permission prompt.
        await apiJson('/api/push/subscribe', 'POST', { subscription: existing.toJSON() })
        setState('enabled')
      } else {
        setState('ready')
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not check notification availability.')
      setState('error')
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const enable = async () => {
    if (busy || !publicKey) return
    setBusy(true)
    setMessage('')
    try {
      let permission = Notification.permission
      if (permission === 'default') permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'ready')
        setMessage(
          permission === 'denied'
            ? 'Notifications are blocked for this site in your browser.'
            : 'Allow notifications in the browser prompt to enable device alerts.',
        )
        return
      }

      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const registration = await navigator.serviceWorker.ready
      let subscription = await registration.pushManager.getSubscription()
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationServerKey(publicKey) as unknown as BufferSource,
        })
      }

      await apiJson('/api/push/subscribe', 'POST', { subscription: subscription.toJSON() })
      setState('enabled')
      setMessage('Device notifications are enabled for this Muxamil account.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not enable device notifications. Please try again.')
      setState('error')
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        await apiJson('/api/push/unsubscribe', 'POST', { endpoint: subscription.endpoint })
        await subscription.unsubscribe()
      }
      setState('ready')
      setMessage('Device notifications are turned off for this browser.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not turn off device notifications.')
      setState('error')
    } finally {
      setBusy(false)
    }
  }

  const buttonLabel = state === 'enabled' ? 'Turn off on this device' : 'Enable device notifications'

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          {state === 'enabled' ? <BellRing className="h-4 w-4" aria-hidden="true" /> : <Bell className="h-4 w-4" aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Device notifications</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Get important Muxamil and Work Hub alerts on this device, even when the website is not open.
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            Sound and vibration depend on your browser, operating system, and device settings.
          </p>
          {message && <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground" role="status">{message}</p>}
          {state === 'unsupported' && <p className="mt-1.5 text-xs text-muted-foreground">This browser does not support Web Push notifications.</p>}
          {state === 'unavailable' && <p className="mt-1.5 text-xs text-muted-foreground">Device notifications are not configured or their storage is temporarily unavailable.</p>}
          {state === 'denied' && <p className="mt-1.5 text-xs text-muted-foreground">Notifications are blocked for this site. Change the site permission in your browser to enable them.</p>}
        </div>
      </div>

      {state === 'enabled' ? (
        <Button type="button" variant="outline" size="sm" onClick={disable} disabled={busy} className="shrink-0">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <BellOff className="mr-2 h-4 w-4" />}
          {buttonLabel}
        </Button>
      ) : state === 'ready' || state === 'error' ? (
        <Button type="button" size="sm" onClick={enable} disabled={busy || !publicKey} className="shrink-0">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <BellRing className="mr-2 h-4 w-4" />}
          {buttonLabel}
        </Button>
      ) : state === 'loading' ? (
        <Button type="button" variant="outline" size="sm" disabled className="shrink-0">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking…
        </Button>
      ) : null}
    </section>
  )
}
