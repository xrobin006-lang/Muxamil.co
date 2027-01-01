'use client'

import { useCallback, useEffect, useState } from 'react'
import { BellRing, Loader2, ShieldCheck, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { apiGet, apiJson } from '@/lib/api-client'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Settings = { admin: Record<string, boolean>; members: Record<string, boolean>; updatedAt: string | null }
type SettingsResponse = { settings: Settings }

const DEFAULTS: Settings = {
  admin: { enabled: true, messages: true, submissions: true, support: true, store: true, moderation: true, reports: true, security: true },
  members: { enabled: true, messages: true, submissions: true, payments: true, support: true, store: true, community: true, security: true },
  updatedAt: null,
}

const GROUPS = [
  {
    key: 'admin' as const,
    title: 'Administrator alerts',
    description: 'Choose which important events send device notifications to administrator accounts.',
    icon: ShieldCheck,
    rows: [
      ['messages', 'Member messages & direct messages'],
      ['submissions', 'Work Hub submissions & review queue'],
      ['support', 'Support and contact messages'],
      ['store', 'Store orders and payment proofs'],
      ['moderation', 'Community posts waiting for approval'],
      ['reports', 'Member, message and store reports'],
      ['security', 'Account security and access changes'],
    ],
  },
  {
    key: 'members' as const,
    title: 'Member alerts',
    description: 'Choose which important decisions and replies send device notifications to members.',
    icon: UsersRound,
    rows: [
      ['messages', 'Admin replies and direct messages'],
      ['submissions', 'Submission received, review and decisions'],
      ['payments', 'Payout progress, receipts and payment status'],
      ['support', 'Support replies and administrator notes'],
      ['store', 'Store order and payment decisions'],
      ['community', 'Community post approval or rejection'],
      ['security', 'Verification, restrictions and account security'],
    ],
  },
] as const

export default function AdminNotificationSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiGet<SettingsResponse>('/api/admin/notification-settings')
      setSettings(data.settings)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load notification controls.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const update = async (audience: 'admin' | 'members', key: string, value: boolean) => {
    if (saving) return
    const previous = settings
    const next: Settings = { ...settings, [audience]: { ...settings[audience], [key]: value } }
    setSettings(next)
    setSaving(true)
    try {
      const result = await apiJson<SettingsResponse>('/api/admin/notification-settings', 'PUT', { settings: next })
      setSettings(result.settings)
      toast.success('Notification preferences saved.')
    } catch (error) {
      setSettings(previous)
      toast.error(error instanceof Error ? error.message : 'Could not save notification preferences.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section id="settings-section-notifications" className="scroll-mt-24 rounded-2xl border bg-card shadow-sm" aria-label="Notification controls">
      <div className="border-b px-4 py-3.5 sm:px-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </span>
          Notification controls
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Control important device alerts for admins and members. Existing in-app notification history stays available; turning alerts off never deletes messages, submissions or records.
        </p>
      </div>
      <div className="space-y-5 p-4 sm:p-5">
        {loading ? (
          <div className="flex items-center gap-2 py-5 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading notification settings…</div>
        ) : GROUPS.map((group) => {
          const prefs = settings[group.key]
          const Icon = group.icon
          return (
            <div key={group.key} className="rounded-xl border border-border">
              <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <Icon className="mt-0.5 h-5 w-5 text-primary" />
                  <div>
                    <h3 className="text-sm font-semibold">{group.title}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">{group.description}</p>
                  </div>
                </div>
                <label className="flex items-center gap-3 text-sm font-medium">
                  <span>{prefs.enabled ? 'Alerts on' : 'All alerts off'}</span>
                  <Switch checked={prefs.enabled} disabled={saving} onCheckedChange={(value) => void update(group.key, 'enabled', value)} aria-label={`Enable ${group.title}`} />
                </label>
              </div>
              <div className={cn('divide-y divide-border', !prefs.enabled && 'opacity-55')}>
                {group.rows.map(([key, label]: readonly [string, string]) => (
                  <label key={key} className="flex items-center justify-between gap-4 px-4 py-3">
                    <span className="text-sm">{label}</span>
                    <Switch
                      checked={prefs[key] ?? true}
                      disabled={saving || !prefs.enabled}
                      onCheckedChange={(value) => void update(group.key, key, value)}
                      aria-label={label}
                    />
                  </label>
                ))}
              </div>
            </div>
          )
        })}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Members can still control alerts on each of their own devices. Browser permission and OS settings must also allow notifications.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading || saving}>Refresh</Button>
        </div>
      </div>
    </section>
  )
}
