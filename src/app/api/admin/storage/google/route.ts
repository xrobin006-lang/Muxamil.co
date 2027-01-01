import { NextRequest } from 'next/server'
import { ok, guard, errors, fail } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import { getGoogleDriveStorageStatus, setGoogleDriveAccountWrites } from '@/lib/google-drive-storage'

export const dynamic = 'force-dynamic'

export async function GET() {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.notFound()
    return ok({ storage: await getGoogleDriveStorageStatus() })
  })
}

export async function POST(request: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.notFound()
    const body = await request.json().catch(() => null) as { action?: unknown } | null
    if (body?.action !== 'refresh') return fail('Unsupported storage action.', 400)
    return ok({ storage: await getGoogleDriveStorageStatus(true) })
  })
}

export async function PATCH(request: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.notFound()
    const body = await request.json().catch(() => null) as {
      connectionKey?: unknown; enabledForWrites?: unknown
    } | null
    if (
      !body || typeof body.connectionKey !== 'string' ||
      !/^[a-f0-9]{24}$/.test(body.connectionKey) ||
      typeof body.enabledForWrites !== 'boolean'
    ) return fail('Invalid Google Drive storage setting.', 400)
    await setGoogleDriveAccountWrites(body.connectionKey, body.enabledForWrites)
    return ok({ storage: await getGoogleDriveStorageStatus() })
  })
}
