import { NextRequest } from 'next/server'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { freshId } from '@/lib/supabase'
import { supabase, nowIso } from '@/lib/supabase'

/**
 * Lightweight installation analytics (spec §33).
 *
 * One append-only KV row per event; NO device information beyond the event
 * name itself. Uses the existing settings_versions KV convention
 * (feature-store) — no new tables, no PII.
 */

type PwaEventName =
  | 'card_displayed'
  | 'button_clicked'
  | 'prompt_available'
  | 'install_accepted'
  | 'install_dismissed'
  | 'app_installed'
  | 'already_installed'

const VALID: Set<PwaEventName> = new Set([
  'card_displayed', 'button_clicked', 'prompt_available', 'install_accepted',
  'install_dismissed', 'app_installed', 'already_installed',
])

// Bounded in-memory rate limit — one write per event per 30s.
const recent = new Map<string, number>()
const DEDUP_WINDOW_MS = 30_000

export async function POST(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser().catch(() => null)
    if (!user) return errors.unauthorized()

    const body = (await req.json().catch(() => null)) as { event?: string } | null
    const event = String(body?.event ?? '')
    if (!VALID.has(event as PwaEventName)) return fail('Unknown event.')

    const key = `${user.id}:${event}`
    const last = recent.get(key) ?? 0
    if (Date.now() - last < DEDUP_WINDOW_MS) return ok({ recorded: true, deduped: true })
    recent.set(key, Date.now())

    const section = `mux:pwa_event:${freshId()}`
    const { error } = await supabase.from('settings_versions').insert({
      section,
      version_data: {
        event,
        userId: user.id,
        at: nowIso(),
      },
      notes: 'mux platform feature data',
      created_at: nowIso(),
    })
    if (error) return fail('Could not record the event.', 500)
    return ok({ recorded: true })
  })
}
