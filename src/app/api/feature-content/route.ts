import { NextRequest } from 'next/server'
import { supabase } from '@/lib/supabase'
import { guard, ok, fail } from '@/lib/api-helpers'
import { getActiveUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  return guard(async () => {
    const user = await getActiveUser()
    if (!user) return fail('Please sign in.', 401)
    const kind = req.nextUrl.searchParams.get('kind')
    if (kind === 'tutorials') {
      const { data, error } = await supabase.from('mux_feature_tutorials').select('id,title,description,video_url,icon,display_order').eq('is_active', true).order('display_order').order('created_at', { ascending: false })
      if (error) throw new Error(error.message)
      return ok({ items: data ?? [] })
    }
    if (kind === 'statuses') {
      const { data, error } = await supabase.from('mux_status_updates').select('id,title,content,media_url,link_url,created_at,expires_at').eq('is_active', true).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).order('created_at', { ascending: false }).limit(20)
      if (error) throw new Error(error.message)
      return ok({ items: data ?? [] })
    }
    return fail('Unknown content type.')
  })
}
