import { NextRequest } from 'next/server'
import { timingSafeEqual, createHash } from 'node:crypto'
import { ok, fail, guard, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import { runAiEngagementForPost } from '@/lib/ai-automation'

/**
 * Trigger the AI auto-engagement for a post. Two authorised callers:
 *   1. A signed-in admin (manual retry from the panel).
 *   2. The realtime service's scheduler via X-Internal-Key (shared secret in
 *      .env) when it publishes a due scheduled post — no browser involved.
 * The run itself is dedup-checked (spec §40) so double triggers are no-ops.
 */

/** Constant-time secret compare: fixed-length sha256 digests are compared
 *  with timingSafeEqual, so neither content nor length leaks via timing
 *  (same pattern as the realtime sidecar's control API). */
function internalKeyMatches(presented: string | null): boolean {
  const expected = process.env.INTERNAL_API_KEY || ''
  if (!expected || !presented) return false
  const a = createHash('sha256').update(presented).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const viaInternal = internalKeyMatches(req.headers.get('x-internal-key'))

    if (!viaInternal) {
      const admin = await requireAdmin()
      if (!admin) return errors.forbidden()
    }

    const body = await req.json().catch(() => null)
    const postId = typeof body?.postId === 'string' ? body.postId : ''
    if (!postId) return fail('postId is required.')

    const result = await runAiEngagementForPost(postId)
    return ok({ result })
  })
}
