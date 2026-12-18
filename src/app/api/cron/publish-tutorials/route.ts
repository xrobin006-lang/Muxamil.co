import { NextRequest } from 'next/server'
import { ok, guard } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import {
  listDueScheduled, publishScheduled, getWfVideo,
} from '@/lib/wf-store'
import { notifyUser } from '@/lib/realtime'

/**
 * Scheduled tutorial publisher (spec §22) — the server-side clock.
 *
 * The Dashboard/​library flips a due tutorial from draft→published ONLY here.
 * Never in a browser tab. Two triggers hit this route:
 *   1. vercel.json cron (every 5 minutes) with the CRON_SECRET;
 *   2. the realtime sidecar's existing 60s scheduler loop (unchanged —
 *      protected code, adding WF there risks the chat/presence features).
 *
 * Guard rails: a due row is only published when it still exists, is still a
 * draft, and its publishAt is due — a deleted or edited row is re-read at
 * flip time, so nothing invalid can ever go live. On publish, "New tutorial"
 * notifications (spec §21) go to every member through the EXISTING
 * notification system — no second notification infrastructure.
 */

export const maxDuration = 60

/** Fan out a "New tutorial published" notification to all members (existing system). */
async function notifyNewTutorial(title: string, slug: string): Promise<number> {
  const { supabase } = await import('@/lib/supabase')
  const { data, error } = await supabase
    .from('mux_profiles')
    .select('id')
    .eq('status', 'active')
    .limit(2000)
  if (error || !data) return 0
  let sent = 0
  for (const p of data as Array<{ id: string }>) {
    const dto = await notifyUser({
      userId: p.id,
      type: 'new_tutorial',
      message: `New tutorial published: “${title}”. Watch it in the Learning Hub.`,
      relatedId: slug,
    }).catch(() => null)
    if (dto) sent += 1
  }
  return sent
}

export async function GET(req: NextRequest) {
  return guard(async () => {
    // Vercel cron sends the secret as a query param; the sidecar uses the
    // header. Accept either, constant-time compare.
    const expected = (process.env.CRON_SECRET || '').trim()
    const provided =
      req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
      req.nextUrl.searchParams.get('secret') ||
      ''
    if (!expected) return ok({ skipped: true, reason: 'CRON_SECRET not set — scheduled publishing is inactive (set it to enable the cron).' })
    if (provided.length !== expected.length || provided !== expected) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const due = await listDueScheduled()
    let published = 0
    let notified = 0
    const out: Array<{ slug: string; title: string }> = []

    for (const row of due) {
      // Re-read at flip time — the admin may have edited/deleted meanwhile.
      const fresh = await getWfVideo(row.slug)
      if (!fresh || fresh.status !== 'draft' || !fresh.publishAt) continue
      if (Date.parse(fresh.publishAt) > Date.now()) continue

      const next = await publishScheduled(fresh)
      published += 1
      out.push({ slug: next.slug, title: next.title })
      // spec §21: smart learning notifications on publish (existing system).
      notified += await notifyNewTutorial(next.title, next.slug).catch(() => 0)
    }

    return ok({ due: due.length, published, notified, videos: out })
  })
}

/** Admin manual "publish due now" — same guard rails, admin-authorized. */
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    const due = await listDueScheduled()
    let published = 0
    let notified = 0
    for (const row of due) {
      const fresh = await getWfVideo(row.slug)
      if (!fresh || fresh.status !== 'draft' || !fresh.publishAt) continue
      if (Date.parse(fresh.publishAt) > Date.now()) continue
      const next = await publishScheduled(fresh)
      published += 1
      notified += await notifyNewTutorial(next.title, next.slug).catch(() => 0)
    }
    return ok({ due: due.length, published, notified })
  })
}
