-- CodenGames Supabase Schema (Hauptdatenbank für CodenGames; Firebase Firestore dient nur als Ausweich-Datenbank)
-- Einmalig im Supabase SQL-Editor (https://supabase.com/dashboard/project/qirskbwoulmlijffidys/sql/new) ausführen.

create table if not exists public.cg_profiles (
  uid text primary key,
  email text not null default '',
  app_name text not null,
  app_name_lower text not null unique,
  bio text not null default '',
  avatar_color text not null default '#3B82F6',
  status_text text not null default '',
  current_game text not null default '',
  az_token text not null default '',
  az_pass_enc text not null default '',
  stats jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cg_profiles_last_seen_idx on public.cg_profiles (last_seen desc);

create table if not exists public.cg_friendships (
  id text primary key,
  requester_uid text not null,
  addressee_uid text not null,
  status text not null check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cg_friendships_req_idx on public.cg_friendships (requester_uid);
create index if not exists cg_friendships_addr_idx on public.cg_friendships (addressee_uid);

create table if not exists public.cg_servers (
  id text primary key,
  name text not null,
  icon text not null default 'sports_esports',
  color text not null default '#3B82F6',
  description text not null default '',
  owner_uid text not null,
  invite_code text not null unique,
  is_official boolean not null default false,
  member_uids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.cg_channels (
  id text primary key,
  server_id text not null references public.cg_servers(id) on delete cascade,
  name text not null,
  topic text not null default '',
  kind text not null default 'text',
  created_at timestamptz not null default now()
);
create index if not exists cg_channels_server_idx on public.cg_channels (server_id);

create table if not exists public.cg_messages (
  id text primary key,
  channel_id text not null references public.cg_channels(id) on delete cascade,
  server_id text not null,
  sender_uid text not null,
  sender_name text not null,
  sender_color text not null default '#3B82F6',
  body text not null,
  game_tag text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists cg_messages_channel_idx on public.cg_messages (channel_id, created_at desc);

create table if not exists public.cg_dms (
  id text primary key,
  pair_key text not null,
  sender_uid text not null,
  recipient_uid text not null,
  sender_name text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists cg_dms_pair_idx on public.cg_dms (pair_key, created_at desc);
create index if not exists cg_dms_recipient_idx on public.cg_dms (recipient_uid);

-- Row Level Security (Zugriff über Coden-Backend-API mit Firebase-Auth + Owner-Prüfung)
alter table public.cg_profiles enable row level security;
alter table public.cg_friendships enable row level security;
alter table public.cg_servers enable row level security;
alter table public.cg_channels enable row level security;
alter table public.cg_messages enable row level security;
alter table public.cg_dms enable row level security;

do $$
declare
  tbl text;
begin
  foreach tbl in array array['cg_profiles','cg_friendships','cg_servers','cg_channels','cg_messages','cg_dms']
  loop
    execute format('drop policy if exists "cg_api_all" on public.%I', tbl);
    execute format('create policy "cg_api_all" on public.%I for all to anon, authenticated using (true) with check (true)', tbl);
  end loop;
end $$;
