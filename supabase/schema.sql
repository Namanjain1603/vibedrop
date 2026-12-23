-- ============================================================================
-- VibeDrop — Collaborative Party Auto-DJ Jukebox Schema (Supabase / Postgres)
-- ============================================================================
-- Run this entire file in Supabase Dashboard -> SQL Editor -> New Query.

-- Enable pgcrypto for gen_random_uuid() if not already enabled
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ROOMS
-- ----------------------------------------------------------------------------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique check (room_code ~ '^[0-9]{6}$'),
  host_pin text not null,
  is_paused boolean not null default false,
  best_part_only boolean not null default true,
  playback_state jsonb not null default '{"is_playing": false, "current_time_sec": 0, "updated_at": 0}'::jsonb,
  created_at timestamptz not null default now()
);

-- Safe upgrade for existing deployments
alter table public.rooms
  add column if not exists playback_state jsonb not null
  default '{"is_playing": false, "current_time_sec": 0, "updated_at": 0}'::jsonb;

create index if not exists idx_rooms_room_code on public.rooms (room_code);

-- ----------------------------------------------------------------------------
-- 2. QUEUE ITEMS
-- ----------------------------------------------------------------------------
create table if not exists public.queue_items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  video_id text not null,
  title text not null,
  author text,
  thumbnail text,
  duration_sec integer not null check (duration_sec > 0),
  start_sec integer not null default 0 check (start_sec >= 0),
  end_sec integer not null check (end_sec > 0),
  has_heatmap boolean not null default false,
  upvotes integer not null default 0 check (upvotes >= 0),
  added_by text not null default 'Guest',
  device_id text,
  status text not null default 'queued'
    check (status in ('queued', 'playing', 'played', 'skipped')),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_queue_items_room_status_pos
  on public.queue_items (room_id, status, position asc, created_at asc);

create index if not exists idx_queue_items_room_video_active
  on public.queue_items (room_id, video_id)
  where status in ('queued', 'playing');

create index if not exists idx_queue_items_room_device_recent
  on public.queue_items (room_id, device_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 3. SONG CACHE (Heatmap Auto-Detection Cache)
-- ----------------------------------------------------------------------------
create table if not exists public.song_cache (
  video_id text primary key,
  start_sec integer not null default 0 check (start_sec >= 0),
  end_sec integer not null check (end_sec > 0),
  duration_sec integer not null check (duration_sec > 0),
  has_heatmap boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
-- VibeDrop MVP uses zero-login guests and server-side API routes (with
-- SUPABASE_SERVICE_ROLE_KEY for privileged writes). Client Realtime subscribes
-- using the anon key, so we allow SELECT on rooms and queue_items only.
-- Keep writes restricted to the service role key on the Next.js API server.
alter table public.rooms enable row level security;
alter table public.queue_items enable row level security;
alter table public.song_cache enable row level security;

drop policy if exists "Allow public read rooms" on public.rooms;
create policy "Allow public read rooms"
  on public.rooms for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow public read queue_items" on public.queue_items;
create policy "Allow public read queue_items"
  on public.queue_items for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow public read song_cache" on public.song_cache;
create policy "Allow public read song_cache"
  on public.song_cache for select
  to anon, authenticated
  using (true);

-- Note: If you intentionally omit SUPABASE_SERVICE_ROLE_KEY and only provide
-- NEXT_PUBLIC_SUPABASE_ANON_KEY, uncomment the permissive MVP policies below:
-- create policy "MVP anon insert rooms" on public.rooms for insert to anon with check (true);
-- create policy "MVP anon update rooms" on public.rooms for update to anon using (true);
-- create policy "MVP anon all queue_items" on public.queue_items for all to anon using (true) with check (true);
-- create policy "MVP anon all song_cache" on public.song_cache for all to anon using (true) with check (true);

-- ----------------------------------------------------------------------------
-- 5. SUPABASE REALTIME
-- ----------------------------------------------------------------------------
-- Enable Postgres Changes broadcast on rooms and queue_items
alter table public.rooms replica identity full;
alter table public.queue_items replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'queue_items'
  ) then
    alter publication supabase_realtime add table public.queue_items;
  end if;
end $$;
