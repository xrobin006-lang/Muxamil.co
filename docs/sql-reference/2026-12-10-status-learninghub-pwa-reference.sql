-- ============================================================================
-- Muxamil.co (CommHub) — STATUS SYSTEM + WEBSITE FEATURES LEARNING HUB + PWA
-- ============================================================================
-- Status: REFERENCE ONLY — NOT REQUIRED.
--
-- The features shipped with this migration are ALREADY LIVE via the
-- platform's KV convention: all new structures are stored as `mux:`-prefixed
-- rows in the SHARED project's existing `settings_versions` table (see
-- src/lib/feature-store.ts). This works today because the live Supabase
-- project accepts no DDL from the app (no DB password — same constraint
-- documented in 2026-08-30-pending-features-reference.sql).
--
-- WHEN DB ACCESS EXISTS you MAY run this file to move the four collections
-- to dedicated tables for stronger typing, indexes and RLS. Note:
--   * Running it does NOT migrate the KV rows automatically — write a
--     short backfill script (read mux:... sections, INSERT INTO ...).
--   * Or keep the KV store as-is: it remains the app's source of truth
--     either way and needs no action.
--
-- The PWA (Part 6) needs no database objects at all.
-- ============================================================================

-- 1) STATUS SYSTEM (spec Part 4 / §9.1 / §9.2) -------------------------------

create table if not exists mux_statuses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references mux_profiles(id) on delete cascade,
  kind         text not null check (kind in ('image','video','youtube','text','link')),
  media_url    text,
  mime_type    text,
  file_size    integer,
  youtube_url  text,
  text_content text,
  text_align   text check (text_align in ('left','center','right')),
  text_bg      text,
  link_url     text,
  link_title   text,
  link_desc    text,
  caption      text,
  visibility   text not null default 'public' check (visibility in ('public','members')),
  removed_at   timestamptz,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '24 hours'),
  check (expires_at > created_at),
  check (expires_at <= created_at + interval '7 days')
);

create index if not exists mux_statuses_active_idx on mux_statuses (user_id, created_at desc)
  where removed_at is null;
create index if not exists mux_statuses_expiry_idx on mux_statuses (expires_at);

create table if not exists mux_status_views (
  status_id  uuid not null references mux_statuses(id) on delete cascade,
  viewer_key text not null check (viewer_key ~ '^(u:[0-9a-f-]{36}|a:[0-9a-f]{24})$'),
  viewed_at  timestamptz not null default now(),
  primary key (status_id, viewer_key)
);

create index if not exists mux_status_views_status_idx on mux_status_views (status_id);

create table if not exists mux_status_permissions (
  user_id    uuid primary key references mux_profiles(id) on delete cascade,
  granted_by uuid not null references mux_profiles(id) on delete cascade,
  granted_at timestamptz not null default now()
);

-- Optional single-row settings (publishing master switch). The KV store uses
-- mux:status_settings; native equivalent:
create table if not exists mux_status_settings (
  id                 integer primary key default 1 check (id = 1),
  publishing_enabled boolean not null default true,
  updated_at         timestamptz not null default now()
);

-- 2) WEBSITE FEATURES / VIDEO LEARNING HUB (spec Part 5 / §9.3) --------------
-- Videos are hosted on YouTube ONLY — the platform stores metadata, custom
-- thumbnails and creator logos, never video files.

create table if not exists mux_wf_categories (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  slug         text not null unique,
  description  text not null default '',
  icon         text,
  display_order integer not null default 0,
  is_published boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists mux_wf_videos (
  id                uuid primary key default gen_random_uuid(),
  title             text not null,
  slug              text not null unique,
  youtube_url       text not null,
  youtube_video_id  text not null check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  short_description text not null default '',
  full_description  text not null default '',
  supporting        jsonb not null default '{"steps":[],"notes":[],"links":[]}',
  chapters          jsonb not null default '[]',
  category_slug     text references mux_wf_categories(slug) on delete set null,
  thumbnail_url     text,
  creator_name      text,
  creator_logo_url  text,
  duration_text     text,
  is_featured       boolean not null default false,
  status            text not null default 'draft' check (status in ('published','draft')),
  display_order     integer not null default 0,
  created_by        uuid not null references mux_profiles(id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists mux_wf_videos_published_idx
  on mux_wf_videos (is_featured desc, display_order, created_at desc)
  where status = 'published';

create table if not exists mux_wf_views (
  video_slug text not null references mux_wf_videos(slug) on delete cascade,
  viewer_key text not null,
  view_count integer not null default 1,
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  primary key (video_slug, viewer_key)
);

create table if not exists mux_wf_settings (
  id            integer primary key default 1 check (id = 1),
  featured_slug text references mux_wf_videos(slug) on delete set null,
  updated_at    timestamptz not null default now()
);

-- 3) POST SOCIAL VIDEO LINKS (spec Part 8) ------------------------------------
-- The KV store uses mux:post_video:<postId>. Native equivalent:

create table if not exists mux_post_video_links (
  post_id       uuid primary key references mux_posts(id) on delete cascade,
  provider      text not null check (provider in ('youtube','facebook','instagram','vimeo')),
  url           text not null,
  embed_url     text not null,
  video_id      text not null,
  thumbnail_url text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- 4) ROW LEVEL SECURITY --------------------------------------------------------
-- All access flows through server-side routes using the service-role key
-- (authorization enforced in /api/statuses*, /api/website-features* and
-- /api/admin/*). Enable RLS so the anon/publishable key can never touch
-- these tables directly, then add policies if you ever want direct client
-- reads (the KV store pattern needs none):

alter table mux_statuses            enable row level security;
alter table mux_status_views        enable row level security;
alter table mux_status_permissions  enable row level security;
alter table mux_status_settings     enable row level security;
alter table mux_wf_categories       enable row level security;
alter table mux_wf_videos           enable row level security;
alter table mux_wf_views            enable row level security;
alter table mux_wf_settings         enable row level security;
alter table mux_post_video_links    enable row level security;

-- Public read policies (only when you switch to native tables with direct
-- client access):
-- create policy "public can read published wf content" on mux_wf_videos
--   for select using (status = 'published');
-- create policy "public can read published wf categories" on mux_wf_categories
--   for select using (is_published);

-- ============================================================================
-- MANUAL STEPS SUMMARY (none required for the KV implementation):
--   * No SQL editor action needed — the features run on settings_versions.
--   * This file exists for the day dedicated tables are preferred.
-- ============================================================================
