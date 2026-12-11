import { createHash } from 'crypto'
import { supabase, nowIso } from '@/lib/supabase'

/**
 * Namespaced KV collections over the SHARED Supabase project's existing
 * `settings_versions` table (columns: section text, version_data jsonb,
 * actor_id uuid, notes text, created_at timestamptz).
 *
 * Why: the platform's live Supabase project cannot receive DDL from the app
 * (no DB password — see supabase/migrations/2026-08-30-pending-features.sql
 * header). The established convention (src/lib/compat-store.ts) is to store
 * new feature structures as `mux:`-prefixed rows in settings_versions. The
 * Status system and the Learning Hub follow exactly that model, so the
 * features work on deploy WITHOUT any SQL editor step.
 *
 * Layout (one row = one record; JSON never trusts unvalidated input):
 *   mux:status:<uuid>            → one status item (media/text/youtube/link)
 *   mux:status_view:<hash>       → one unique viewer per status (seen marks)
 *   mux:status_perm:<uuid>       → per-user publishing permission grant
 *   mux:status_settings          → global switches (single row, upsert)
 *   mux:wf_cat:<slug>            → Learning Hub category
 *   mux:wf_video:<slug>          → Learning Hub video (drafts stay private)
 *   mux:wf_view:<videoSlug>:<hash> → video page-view counter rows
 *   mux:wf_settings              → Learning Hub single-row settings
 *
 * A reference SQL migration with equivalent native tables ships in
 * supabase/migrations/2026-12-10-status-learninghub-pwa.sql for the day DB
 * access exists; if it is ever applied these rows remain the source of truth.
 */

export const KV = {
  postVideo: (postId: string) => `mux:post_video:${postId}`,
  postVideoLike: 'mux:post_video:%',
  statusItem: (id: string) => `mux:status:${id}`,
  statusItemLike: 'mux:status:%',
  statusView: (statusId: string, viewerHash: string) => `mux:status_view:${statusId}:${viewerHash}`,
  statusViewLikeForStatus: (statusId: string) => `mux:status_view:${statusId}:%`,
  statusViewLikeAll: 'mux:status_view:%',
  statusPerm: (userId: string) => `mux:status_perm:${userId}`,
  statusPermLike: 'mux:status_perm:%',
  statusSettings: 'mux:status_settings',
  wfCategory: (slug: string) => `mux:wf_cat:${slug}`,
  wfCategoryLike: 'mux:wf_cat:%',
  wfVideo: (slug: string) => `mux:wf_video:${slug}`,
  wfVideoLike: 'mux:wf_video:%',
  wfView: (videoSlug: string, viewerHash: string) => `mux:wf_view:${videoSlug}:${viewerHash}`,
  wfViewLikeForVideo: (videoSlug: string) => `mux:wf_view:${videoSlug}:%`,
  wfSettings: 'mux:wf_settings',
} as const

// ---------------------------------------------------------------------------
// Availability probe (same contract as compat-store)
// ---------------------------------------------------------------------------

let readyPromise: Promise<boolean> | null = null
async function probe(): Promise<boolean> {
  try {
    const { error } = await supabase.from('settings_versions').select('id').limit(1)
    const unavailable =
      error && (error.code === '42P01' || error.code === 'PGRST205' || error.code === '42501')
    return !unavailable
  } catch {
    return false
  }
}

/** True when the KV store is readable (table exists + granted). */
export function kvReady(): Promise<boolean> {
  readyPromise ??= probe()
  return readyPromise
}

// ---------------------------------------------------------------------------
// Generic row helpers
// ---------------------------------------------------------------------------

type KvRow = {
  id: string
  section: string
  version_data: Record<string, unknown> | null
  created_at: string
}

/** Read one row's JSON (null when missing/unreadable). */
export async function kvRead<T>(section: string): Promise<T | null> {
  const { data, error } = await supabase
    .from('settings_versions')
    .select('id,section,version_data,created_at')
    .eq('section', section)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  return ((data as KvRow).version_data as T) ?? null
}

/** Read many rows' JSON by section prefix, newest-first. */
export async function kvList<T>(sectionPrefix: string, cap = 500): Promise<Array<{ section: string; data: T; createdAt: string }>> {
  const { data, error } = await supabase
    .from('settings_versions')
    .select('id,section,version_data,created_at')
    .like('section', sectionPrefix)
    .order('created_at', { ascending: false })
    .limit(cap)
  if (error || !data) return []
  const out: Array<{ section: string; data: T; createdAt: string }> = []
  for (const row of data as KvRow[]) {
    if (row.version_data) out.push({ section: row.section, data: row.version_data as T, createdAt: row.created_at })
  }
  return out
}

/**
 * Insert-or-replace one row keyed by section. settings_versions has no
 * unique constraint on section, so upsert = delete-all-for-section + insert
 * (the row count per section is 1 after this; historical rows for audit are
 * intentionally not kept — the KV namespaces here are operational state,
 * not an audit log; sensitive admin actions still hit wg_admin_audit_logs).
 */
export async function kvWrite(section: string, data: Record<string, unknown>): Promise<void> {
  const { error: delError } = await supabase.from('settings_versions').delete().eq('section', section)
  if (delError) throw new Error(delError.message)
  const { error: insError } = await supabase.from('settings_versions').insert({
    section,
    version_data: data,
    notes: 'mux platform feature data',
    created_at: nowIso(),
  })
  if (insError) throw new Error(insError.message)
}

/** Remove one row. Missing rows are a no-op. */
export async function kvDelete(section: string): Promise<void> {
  const { error } = await supabase.from('settings_versions').delete().eq('section', section)
  if (error) throw new Error(error.message)
}

/** Delete every row in a section prefix. Returns count deleted (best effort). */
export async function kvDeletePrefix(sectionPrefix: string): Promise<number> {
  const { data, error } = await supabase.from('settings_versions').delete().eq('section', sectionPrefix).select('id')
  if (error) throw new Error(error.message)
  return (data ?? []).length
}

// ---------------------------------------------------------------------------
// Viewer identity (privacy-conscious)
// ---------------------------------------------------------------------------

/**
 * Stable per-status viewer key. Signed-in users → their uuid (never
 * exposed beyond the status owner's viewer list). Anonymous visitors → a
 * client-generated random id stored in localStorage (mux-visitor-id), hashed
 * with SHA-256 before use. This is an approximate, privacy-conscious
 * identifier: it counts the same browser as the same viewer but cannot
 * identify a person, and we say so honestly in the UI.
 */
export function viewerKey(userId: string | null, anonId: string | null): string | null {
  if (userId) return `u:${userId}`
  if (anonId && /^[A-Za-z0-9_-]{8,64}$/.test(anonId)) {
    return `a:${createHash('sha256').update(anonId).digest('hex').slice(0, 24)}`
  }
  return null
}

export function viewerHashToKey(raw: string | null): string | null {
  if (!raw) return null
  if (/^u:[0-9a-f-]{36}$/i.test(raw)) return raw
  if (/^a:[0-9a-f]{24}$/.test(raw)) return raw
  return null
}
