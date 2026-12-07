
-- Muxamil.co feature tutorials and status updates

create table if not exists public.mux_feature_tutorials (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 120),
  description text not null default '' check (char_length(description) <= 500),
  video_url text not null,
  icon text not null default 'play-circle',
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mux_status_updates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  content text not null check (char_length(content) between 1 and 2000),
  media_url text,
  link_url text,
  is_active boolean not null default true,
  expires_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Safely add missing columns if an earlier incomplete
-- version of the migration created the table already.

alter table public.mux_status_updates
  add column if not exists is_active boolean not null default true,
  add column if not exists expires_at timestamptz,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create index if not exists mux_feature_tutorials_active_order_idx
  on public.mux_feature_tutorials
  (is_active, display_order, created_at desc);

create index if not exists mux_status_updates_active_expiry_idx
  on public.mux_status_updates
  (is_active, expires_at, created_at desc);

alter table public.mux_feature_tutorials enable row level security;
alter table public.mux_status_updates enable row level security;
