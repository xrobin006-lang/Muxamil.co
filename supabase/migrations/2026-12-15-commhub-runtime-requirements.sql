-- Muxamil.co CommHub runtime schema requirements (additive, idempotent).
-- Required by current source routes/services: profile banner persistence,
-- notification preferences, AI engagement audit/deduplication tables, and the
-- public banner Storage bucket.
--
-- Apply only after 2026-08-30-init-schema.sql. On an existing shared project,
-- take a backup and inspect the existing objects read-only before applying.
-- This migration intentionally does NOT create poll tables: the current
-- source has no poll APIs/UI and the old reference SQL has no complete RLS.

BEGIN;

-- Profile banner URLs are persisted by /api/profile.
ALTER TABLE public.mux_profiles
  ADD COLUMN IF NOT EXISTS banner_url text;

-- Preferences used by GET/PUT /api/notifications/prefs and the realtime
-- notification dispatcher. The `messages` column is part of the live DTO and
-- must exist alongside new_posts, reactions, replies and mentions.
CREATE TABLE IF NOT EXISTS public.mux_notification_prefs (
  user_id uuid PRIMARY KEY REFERENCES public.mux_profiles(id) ON DELETE CASCADE,
  new_posts boolean NOT NULL DEFAULT true,
  reactions boolean NOT NULL DEFAULT true,
  replies boolean NOT NULL DEFAULT true,
  mentions boolean NOT NULL DEFAULT true,
  messages boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Repair partially-created preference tables without replacing saved values.
ALTER TABLE public.mux_notification_prefs
  ADD COLUMN IF NOT EXISTS new_posts boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS reactions boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS replies boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS mentions boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS messages boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.mux_notification_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mux_notification_prefs FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mux_notification_prefs TO service_role;

DROP TRIGGER IF EXISTS touch_updated_at ON public.mux_notification_prefs;
CREATE TRIGGER touch_updated_at
  BEFORE UPDATE ON public.mux_notification_prefs
  FOR EACH ROW EXECUTE FUNCTION public.mux_touch_updated_at();

COMMENT ON TABLE public.mux_notification_prefs IS
  'Per-user CommHub notification preferences; server-side service-role access only.';
COMMENT ON COLUMN public.mux_profiles.banner_url IS
  'Public profile banner URL; written only by the authenticated server-side profile API.';

-- AI system engagement. These tables are referenced by src/lib/ai-automation.ts
-- but were absent from the supplied fresh-project migration set. Reactions are
-- private backend data; their public disclosure remains controlled by the API.
CREATE TABLE IF NOT EXISTS public.mux_post_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.mux_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.mux_profiles(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (emoji IN ('like', 'love', 'haha', 'wow', 'sad', 'fire')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mux_ai_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.mux_posts(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.mux_profiles(id) ON DELETE CASCADE,
  job_type text NOT NULL,
  trigger_source text NOT NULL DEFAULT 'auto',
  provider text,
  comment_id uuid REFERENCES public.mux_comments(id) ON DELETE SET NULL,
  source_log_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mux_post_reactions_post_user_idx
  ON public.mux_post_reactions (post_id, user_id);
CREATE INDEX IF NOT EXISTS mux_ai_jobs_post_type_comment_idx
  ON public.mux_ai_jobs (post_id, job_type, comment_id);
CREATE INDEX IF NOT EXISTS mux_ai_jobs_created_at_idx
  ON public.mux_ai_jobs (created_at DESC);

-- Enforce one reaction per user/post on clean data. Existing duplicates are
-- preserved and reported rather than deleted or causing migration failure.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.mux_post_reactions
    GROUP BY post_id, user_id
    HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS mux_post_reactions_post_user_unique
      ON public.mux_post_reactions (post_id, user_id);
  ELSE
    RAISE WARNING 'Skipped mux_post_reactions uniqueness index: duplicate (post_id,user_id) rows exist; reconcile them manually after backup.';
  END IF;
END
$$;

ALTER TABLE public.mux_post_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mux_ai_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mux_post_reactions, public.mux_ai_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mux_post_reactions, public.mux_ai_jobs TO service_role;

COMMENT ON TABLE public.mux_post_reactions IS
  'Server-managed reaction records used by the AI engagement service; no direct client access.';
COMMENT ON TABLE public.mux_ai_jobs IS
  'Server-managed AI engagement deduplication/audit rows; no direct client access.';

-- /api/upload stores profile banners in this dedicated public bucket. The
-- upload API enforces an 8 MiB per-file limit and authenticated ownership path.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('mux-banners', 'mux-banners', true, 8388608)
ON CONFLICT (id) DO UPDATE
  SET name = EXCLUDED.name,
      public = true,
      file_size_limit = EXCLUDED.file_size_limit;

COMMIT;
