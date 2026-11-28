-- =====================================================================
-- Agent Swarm backend — run ONCE in Supabase Dashboard → SQL Editor.
--
-- Setup order:
--   1. Create a project at https://supabase.com
--   2. Authentication → Sign In / Sign Up → enable the Email provider.
--      (Leave "Confirm email" ON for production; turn it OFF if you want
--      frictionless testing — the app handles both cases.)
--   3. Paste this whole file into SQL Editor → Run.
--   4. Project Settings → API → copy the Project URL + anon public key
--      into src/supabase-config.js (NEVER the service_role key).
--
-- What you get:
--   - public.profiles : one row per user (display name shown in the app)
--   - public.swarms   : whole-swarm cloud snapshots, owner-only access
--   - Row-Level Security: signed-in users can read profiles, but can only
--     create/read/update/delete their OWN profile row and swarm rows.
-- =====================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'swarmling',
  created_at timestamptz not null default now()
);

create table if not exists public.swarms (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  name text not null default 'Untitled swarm',
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists swarms_owner_idx
  on public.swarms (owner, updated_at desc);

-- Keep updated_at fresh on every edit.
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists swarms_touch on public.swarms;
create trigger swarms_touch
  before update on public.swarms
  for each row execute function public.touch_updated_at();

-- ---------------- Row-Level Security ----------------
alter table public.profiles enable row level security;
alter table public.swarms enable row level security;

drop policy if exists "profiles readable by signed-in users" on public.profiles;
create policy "profiles readable by signed-in users"
  on public.profiles for select to authenticated using (true);

drop policy if exists "users manage own profile" on public.profiles;
create policy "users manage own profile"
  on public.profiles for all to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "owners manage own swarms" on public.swarms;
create policy "owners manage own swarms"
  on public.swarms for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);
