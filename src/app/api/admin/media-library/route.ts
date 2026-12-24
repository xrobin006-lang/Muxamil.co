import { guard, ok, errors } from '@/lib/api-helpers'
import { requireAdmin } from '@/lib/auth'
import { BUCKETS, storagePublicUrl, supabase } from '@/lib/supabase'

const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|avif|gif)$/i

export const dynamic = 'force-dynamic'

export async function GET() {
  return guard(async () => {
    const admin = await requireAdmin()
    if (!admin) return errors.notFound()

    const collections = [
      { bucket: BUCKETS.postImage, prefix: `wf/${admin.id}`, source: 'Work Hub' },
      { bucket: BUCKETS.postImage, prefix: `posts/${admin.id}`, source: 'Posts' },
      { bucket: BUCKETS.postImage, prefix: `profiles/${admin.id}`, source: 'Profile images' },
      { bucket: BUCKETS.avatar, prefix: `profiles/${admin.id}`, source: 'Profile photos' },
      { bucket: BUCKETS.banner, prefix: `profiles/${admin.id}`, source: 'Profile banners' },
    ] as const

    const groups = await Promise.all(collections.map(async ({ bucket, prefix, source }) => {
      const { data, error } = await supabase.storage.from(bucket).list(prefix, {
        limit: 100,
        offset: 0,
        sortBy: { column: 'created_at', order: 'desc' },
      })
      if (error) throw new Error(`Could not read the saved image gallery: ${error.message}`)

      return (data ?? []).flatMap((file) => {
        if (!file.id || !file.name || !IMAGE_EXTENSION.test(file.name)) return []
        const path = `${prefix}/${file.name}`
        return [{
          path: `${bucket}/${path}`,
          name: file.name,
          url: storagePublicUrl(bucket, path),
          source,
          updatedAt: file.updated_at ?? file.created_at ?? null,
        }]
      })
    }))

    const images = groups.flat().sort((a, b) =>
      String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')),
    )
    return ok({ images })
  })
}