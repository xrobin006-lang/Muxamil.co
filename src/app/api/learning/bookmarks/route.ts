import { NextRequest } from 'next/server'
import { ok, guard, errors } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'
import { listBookmarks, toggleBookmark } from '@/lib/learning/learning-store'

/**
 * Save for Later (spec §16). Authenticated users only; one toggle endpoint +
 * the user's list. Removing a bookmark never touches the shared tutorial.
 */

export async function GET() {
  return guard(async () => {
    const user = await getActiveUser().catch(() => null)
    if (!user) return errors.unauthorized()
    return ok({ bookmarks: await listBookmarks(user.id) })
  })
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser().catch(() => null)
    if (!user) return errors.unauthorized()
    const body = (await req.json().catch(() => null)) as { videoSlug?: string } | null
    const slug = String(body?.videoSlug ?? '')
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) return errors.badRequest()
    const res = await toggleBookmark(user.id, slug)
    return ok(res)
  })
}
