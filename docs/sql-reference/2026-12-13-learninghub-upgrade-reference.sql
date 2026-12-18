-- ============================================================================
-- Muxamil.co (CommHub) — LEARNING HUB UPGRADE (v1.3)
-- ============================================================================
-- Status: REFERENCE ONLY — NOT REQUIRED.
--
-- Everything in this upgrade is ALREADY LIVE through the platform's KV
-- convention: new structures are `mux:`-prefixed rows in the existing
-- settings_versions table (src/lib/feature-store.ts), and additive JSON
-- fields on existing mux:wf_video rows (src/lib/wf-store.ts). The live
-- Supabase project accepts no DDL from the app (no DB password — constraint
-- documented in 2026-08-30-pending-features-reference.sql).
--
-- WHEN DB ACCESS EXISTS you MAY run this file to move the learning-domain
-- collections to dedicated tables. Note:
--   * Running it does NOT migrate the KV rows automatically — write a short
--     backfill script (read mux:... sections, INSERT INTO ...).
--   * Or keep the KV store as-is: it remains the app's source of truth
--     either way and needs no action.
--
-- Everything here is ADDITIVE. No existing table is dropped or truncated;
-- the reference wf tables from 2026-12-10 (mux_wf_*) are ALTERed only.
-- ============================================================================

-- 1) PLAYBACK PROGRESS (Continue Watching, spec §11) -------------------------

create table if not exists mux_wf_progress (
  user_id          uuid not null,
  video_slug       text not null,
  position_seconds integer not null default 0 check (position_seconds >= 0),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  completion_pct   integer not null default 0 check (completion_pct between 0 and 100),
  completed        boolean not null default false,
  started_at       timestamptz,
  updated_at       timestamptz not null default now(),
  primary key (user_id, video_slug)
);

create index if not exists mux_wf_progress_user_idx on mux_wf_progress (user_id, updated_at desc);

-- 2) SAVED TUTORIALS (Save for Later, spec §16) ------------------------------

create table if not exists mux_wf_bookmarks (
  user_id    uuid not null,
  video_slug text not null,
  saved_at   timestamptz not null default now(),
  primary key (user_id, video_slug)
);

create index if not exists mux_wf_bookmarks_user_idx on mux_wf_bookmarks (user_id, saved_at desc);

-- 3) TUTORIAL FEEDBACK (spec §20) ---------------------------------------------

create table if not exists mux_wf_feedback (
  id         uuid primary key default gen_random_uuid(),
  video_slug text not null,
  user_id    uuid not null,
  rating     text not null check (rating in ('yes','partial','help')),
  message    text not null default '',
  created_at timestamptz not null default now(),
  unique (video_slug, user_id)
);

create index if not exists mux_wf_feedback_video_idx on mux_wf_feedback (video_slug, created_at desc);

-- 4) ANALYTICS EVENTS (spec §18 — privacy-conscious) --------------------------

create table if not exists mux_wf_events (
  id               uuid primary key default gen_random_uuid(),
  video_slug       text not null,
  user_id          uuid,
  viewer_key       text not null check (viewer_key ~ '^(u:[0-9a-f-]{36}|a:[0-9a-f]{24})$'),
  kind             text not null check (kind in ('start','heartbeat','complete','error','resume')),
  position_seconds integer not null default 0,
  duration_seconds integer not null default 0,
  playback_source  text not null,
  error_detail    text,
  created_at       timestamptz not null default now()
);

create index if not exists mux_wf_events_video_idx on mux_wf_events (video_slug, created_at desc);
create index if not exists mux_wf_events_time_idx on mux_wf_events (created_at desc);

-- 5) VIDEO HEALTH (spec §19) ---------------------------------------------------

create table if not exists mux_wf_health (
  video_slug     text primary key,
  source_kind    text not null default 'youtube',
  state          text not null check (state in ('working','processing','playback-issue','unavailable','upload-failed')),
  error_detail   text,
  last_checked_at timestamptz not null default now(),
  checked_by     text not null default 'manual' check (checked_by in ('auto','manual'))
);

-- 6) ADDITIVE COLUMNS on the reference wf table (all optional) -----------------

alter table mux_wf_videos
  add column if not exists artwork_icon  text,
  add column if not exists artwork_url   text,
  add column if not exists feature_name  text,
  add column if not exists tags          text[] default '{}',
  add column if not exists related_slugs text[] default '{}',
  add column if not exists publish_at    timestamptz,
  add column if not exists source_kind   text check (source_kind in ('youtube','hosted-bunny','hosted-cloudflare')),
  add column if not exists source_ref    text,
  add column if not exists subtitles     jsonb default '[]';

create index if not exists mux_wf_videos_schedule_idx
  on mux_wf_videos (publish_at)
  where publish_at is not null;

-- 7) RLS — every new table is user-scoped; the platform pattern is
--    server-side enforcement through the authenticated anon/publishable key
--    with these policies guarding direct table access.

alter table mux_wf_progress   enable row level security;
alter table mux_wf_bookmarks  enable row level security;
alter table mux_wf_feedback   enable row level security;
alter table mux_wf_events     enable row level security;
alter table mux_wf_health     enable row level security;

create policy "own progress read"     on mux_wf_progress   for select using (auth.uid() = user_id);
create policy "own progress write"    on mux_wf_progress   for insert with check (auth.uid() = user_id);
create policy "own progress update"   on mux_wf_progress   for update using (auth.uid() = user_id);
create policy "own bookmarks all"     on mux_wf_bookmarks  for all using (auth.uid() = user_id);
create policy "own feedback all"      on mux_wf_feedback   for all using (auth.uid() = user_id);
create policy "no direct event reads" on mux_wf_events     for select using (false);
create policy "no direct health access" on mux_wf_health   for select using (false);
