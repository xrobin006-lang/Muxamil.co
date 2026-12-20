'use client'

import { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff, BellRing, Loader2, ShieldCheck } from 'lucide-react'
import { apiGet, apiJson } from '@/lib/api-client'
import { cn } from '@/lib/utils'

type PushStatus = {
  publicKey: string | null
  persistenceReady: boolean
  subscribed: boolean
  devices: number
}

function applicationServerKey(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = window.atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export function PushNotificationsControl({ className, accountKey }: { className?: string; accountKey?: string }) {
  const normalizedAccountKey = (accountKey || 'signed-in-account').trim().toLowerCase()
  const disabledKey = `muxamil-push-disabled-v1:${normalizedAccountKey}`
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [deviceSubscribed, setDeviceSubscribed] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default')
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const supported = typeof window !== 'undefined'
        && 'Notification' in window
        && 'serviceWorker' in navigator
        && 'PushManager' in window
      if (!supported) {
        setPermission('unsupported')
        setStatus(null)
        setDeviceSubscribed(false)
        return
      }
      setPermission(window.Notification.permission)
      const data = await apiGet<PushStatus>('/api/push/vapid-key')
      setStatus(data)
      let optedOut = false
      try { optedOut = window.localStorage.getItem(disabledKey) === '1' } catch { /* optional preference */ }
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const subscription = await registration.pushManager.getSubscription()
      if (subscription && window.Notification.permission === 'granted' && !optedOut) {
        // Permission and browser subscription can survive deployments or a
        // server-side store outage. Re-upsert the existing endpoint for this account.
        await apiJson('/api/push/subscribe', 'POST', { subscription: subscription.toJSON() })
        setDeviceSubscribed(true)
      } else {
        setDeviceSubscribed(Boolean(data.subscribed) && !optedOut)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check device notification settings.')
    } finally {
      setLoading(false)
    }
  }, [disabledKey])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const enable = async () => {
    if (working) return
    setWorking(true)
    setError(null)
    setNotice(null)
    try {
      try { window.localStorage.removeItem(disabledKey) } catch { /* optional preference */ }
      if (!status?.publicKey || !status.persistenceReady) {
        throw new Error('Device alerts are not configured on the server yet. The website administrator must finish the push setup.')
      }
      const result = await window.Notification.requestPermission()
      setPermission(result)
      if (result !== 'granted') {
        throw new Error(result === 'denied'
          ? 'Notifications are blocked by this browser. Allow notifications for muxamil.co in your browser settings, then try again.'
          : 'Notification permission was not granted.')
      }
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const existing = await registration.pushManager.getSubscription()
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(status.publicKey) as BufferSource,
      })
      await apiJson('/api/push/subscribe', 'POST', { subscription: subscription.toJSON() })
      setDeviceSubscribed(true)
      setStatus((current) => current ? { ...current, subscribed: true, devices: Math.max(1, current.devices) } : current)
      setNotice('Device alerts are enabled. Important requests and decisions can now reach this device.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enable device alerts.')
    } finally {
      setWorking(false)
    }
  }

  const sendTest = async () => {
    if (testing) return
    setTesting(true)
    setError(null)
    setNotice(null)
    try {
      const result = await apiJson<{ success: boolean; devices: number; accepted: number; failed: number }>(
        '/api/push/test', 'POST', {}
      )
      setNotice(`Push service accepted the test alert for ${result.accepted} of ${result.devices} registered device(s). Check this device's notification tray; OS delivery is not guaranteed.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send a test notification.')
    } finally {
      setTesting(false)
    }
  }

  const disable = async () => {
    if (working) return
    setWorking(true)
    setError(null)
    setNotice(null)
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        const result = await apiJson<{ keepBrowserSubscription: boolean }>(
          '/api/push/unsubscribe', 'POST', { endpoint: subscription.endpoint }
        )
        // PushSubscription is browser-wide. Keep it alive when another Muxamil
        // account on this shared profile still has its own server-side link.
        if (!result.keepBrowserSubscription) await subscription.unsubscribe()
      }
      try { window.localStorage.setItem(disabledKey, '1') } catch { /* optional preference */ }
      setDeviceSubscribed(false)
      setStatus((current) => current ? { ...current, subscribed: false, devices: Math.max(0, current.devices - 1) } : current)
      setNotice('Device alerts have been turned off for this account on this device.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not turn off device alerts.')
    } finally {
      setWorking(false)
    }
  }

  const unavailable = permission === 'unsupported'
  const configured = Boolean(status?.publicKey && status.persistenceReady)

  return (
    <section className={cn('rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5', className)} aria-label="Device push notifications">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            {deviceSubscribed ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Important device alerts</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {unavailable
                ? 'This browser does not support web push notifications.'
                : !status && loading
                  ? 'Checking notification support on this device…'
                  : !configured
                    ? 'Push service setup is incomplete. In-app notifications will continue to work.'
                    : deviceSubscribed
                      ? 'Enabled on this device for pending reviews, messages and important decisions only.'
                      : 'Enable alerts here to hear about important pending requests and replies, not ordinary posts or videos.'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:justify-end">
          {loading ? (
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking</span>
          ) : unavailable ? (
            <span className="text-xs text-muted-foreground">Not supported</span>
          ) : deviceSubscribed ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={sendTest} disabled={testing || working} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
                {testing ? 'Sending…' : 'Send test alert'}
              </button>
              <button type="button" onClick={disable} disabled={working || testing} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground hover:bg-accent disabled:opacity-60">
                {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellOff className="h-4 w-4" />}
                Turn off here
              </button>
            </div>
          ) : permission === 'denied' ? (
            <span className="text-xs text-muted-foreground">Blocked by browser</span>
          ) : (
            <button type="button" onClick={enable} disabled={working || !configured} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
              {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
              Enable on this device
            </button>
          )}
        </div>
      </div>
      {permission === 'denied' && !deviceSubscribed && (
        <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">This browser has blocked device alerts. Muxamil cannot reopen the permission prompt automatically; your in-app notifications will continue to work.</p>
      )}
      {error && <p className="mt-3 text-xs text-destructive" role="alert">{error}</p>}
      {notice && <p className="mt-3 flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-400" role="status"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />{notice}</p>}
      {status?.devices && status.devices > 0 && !deviceSubscribed && (
        <p className="mt-2 text-[11px] text-muted-foreground">Your account has {status.devices} other registered device{status.devices === 1 ? '' : 's'}.</p>
      )}
    </section>
  )
}
