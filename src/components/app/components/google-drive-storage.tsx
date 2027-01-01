'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertCircle, CheckCircle2, Cloud, HardDrive, Loader2, Pause, Play, Plus, RefreshCw, ShieldCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiGet, apiJson } from '@/lib/api-client'

type DriveAccount = {
  connectionKey: string; email: string; displayName: string; enabledForWrites: boolean
  quotaLimitBytes: number | null; quotaUsedBytes: number | null; freeBytes: number | null
  quotaCheckedAt: string | null; lastError: string | null
}
type StorageResponse = {
  storage: { configured: boolean; accounts: DriveAccount[]; totalFreeBytes: number; activeAccounts: number }
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'Quota not reported'
  if (bytes <= 0) return '0 B free'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes, unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

function usagePercent(account: DriveAccount): number | null {
  if (!account.quotaLimitBytes || account.quotaLimitBytes <= 0 || account.quotaUsedBytes === null) return null
  return Math.min(100, Math.max(0, Math.round((account.quotaUsedBytes / account.quotaLimitBytes) * 100)))
}

export function GoogleDriveStoragePanel() {
  const [storage, setStorage] = useState<StorageResponse['storage'] | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)
    try {
      const response = refresh
        ? await apiJson<StorageResponse>('/api/admin/storage/google', 'POST', { action: 'refresh' })
        : await apiGet<StorageResponse>('/api/admin/storage/google')
      setStorage(response.storage)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Storage status could not be loaded.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const params = new URLSearchParams(window.location.search)
    const connected = params.get('driveConnected')
    const failure = params.get('driveError')
    if (connected) toast.success(`Google Drive connected: ${connected}`)
    if (failure) toast.error(failure)
    if (connected || failure) {
      params.delete('driveConnected')
      params.delete('driveError')
      const query = params.toString()
      window.history.replaceState({}, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash)
    }
  }, [load])

  const toggleAccount = async (account: DriveAccount) => {
    setBusyKey(account.connectionKey)
    try {
      const response = await apiJson<StorageResponse>('/api/admin/storage/google', 'PATCH', {
        connectionKey: account.connectionKey, enabledForWrites: !account.enabledForWrites,
      })
      setStorage(response.storage)
      toast.success(account.enabledForWrites ? 'New uploads paused for this account.' : 'This account can receive new uploads again.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Storage setting could not be updated.')
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Connected Google Drive accounts</p>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
            Connect as many Google accounts as you need. Muxamil automatically selects an account with enough available space for new public media.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void load(true)} disabled={loading || refreshing}>
            {refreshing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Refresh
          </Button>
          <Button type="button" size="sm" onClick={() => window.location.assign('/api/admin/storage/google/connect')} disabled={!storage?.configured || loading}>
            <Plus className="mr-2 h-4 w-4" /> Connect Google
          </Button>
        </div>
      </div>

      {loading && !storage ? (
        <div className="flex items-center gap-2 rounded-xl border p-5 text-sm text-muted-foreground" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading storage accounts…
        </div>
      ) : null}

      {storage && !storage.configured ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="text-sm font-semibold">Google connection setup is required</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Add the three Google OAuth settings in Vercel Production to enable this feature. Until then, uploads keep using the website’s existing storage.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {storage ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[11px] text-muted-foreground">Connected accounts</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{storage.accounts.length}</p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[11px] text-muted-foreground">Ready for new uploads</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{storage.activeAccounts}</p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[11px] text-muted-foreground">Reported free space across accounts</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{formatBytes(storage.totalFreeBytes)}</p>
          </div>
        </div>
      ) : null}

      {storage?.accounts.length === 0 ? (
        <div className="rounded-xl border border-dashed p-6 text-center">
          <HardDrive className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">No Google accounts connected</p>
          <p className="mt-1 text-xs text-muted-foreground">The current Supabase Storage upload path stays active until an account is connected.</p>
        </div>
      ) : null}

      {storage?.accounts.map((account) => {
        const percent = usagePercent(account)
        const busy = busyKey === account.connectionKey
        return (
          <div key={account.connectionKey} className="rounded-xl border p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Cloud className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{account.displayName || account.email}</p>
                  <p className="truncate text-xs text-muted-foreground">{account.email}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {account.enabledForWrites ? 'Available for automatic uploads' : 'Paused for new uploads · existing media remains connected'}
                  </p>
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void toggleAccount(account)}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : account.enabledForWrites ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}
                {account.enabledForWrites ? 'Pause uploads' : 'Enable uploads'}
              </Button>
            </div>
            <div className="mt-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Google account storage usage</span>
                <span className="font-medium tabular-nums">{percent === null ? formatBytes(account.freeBytes) : `${percent}% used`}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent ?? 0}%` }} />
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {formatBytes(account.freeBytes)} free{account.quotaLimitBytes !== null ? ` of ${formatBytes(account.quotaLimitBytes)}` : ''}
              </p>
            </div>
            {account.lastError ? (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {account.lastError}
              </p>
            ) : (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Account available
              </p>
            )}
          </div>
        )
      })}

      <div className="rounded-xl border bg-muted/20 p-3">
        <p className="flex items-center gap-2 text-xs font-semibold"><ShieldCheck className="h-4 w-4 text-primary" /> Automatic protection</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          New public images, videos, audio, documents, profile images, banners and tutorial media use connected Drive space first. If one account is full or temporarily unavailable, Muxamil tries another account and then falls back to the existing Supabase bucket. Private message attachments stay private in Supabase. Existing media is never moved or deleted automatically.
        </p>
      </div>
    </div>
  )
}
