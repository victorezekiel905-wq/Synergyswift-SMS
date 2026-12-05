-- =========================================================================
-- Presentation & live studio (module "studio"): presentations and service
-- orders, a song library, and live sessions where up to five phones join
-- as cameras with a short code.
--
--  * studio_shows    a presentation, assembly or service: its items in order.
--  * studio_songs    the school's songs and hymns, split into verses/choruses.
--  * studio_live     a live session: the operator's state, the camera code
--                    (only its hash is kept), when the code ends, how many
--                    phones may join and whether each must be approved.
--  * studio_cameras  the phones in a session; each holds a secret token (only
--                    its hash is kept) and is waiting, approved, refused or gone.
--  * studio_signals  short-lived messages that connect a phone's video to the
--                    operator (WebRTC offer, answer, network candidates, stop).
--  * studio_tries    wrong camera codes per network (slows guessing).
--
-- Isolation: every row carries tenant_id; only staff of that school can read or
-- change it. Phones are not signed in: they reach their own camera row only
-- through the server, which checks the token, never through the database.
-- Idempotent. Apply after 20260101011400.
-- =========================================================================

create table if not exists public.studio_shows (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  title       text not null check (length(title) between 1 and 160),
  kind        text not null default 'service' check (kind in ('service','assembly','event','lesson','other')),
  service_date date,
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  theme       jsonb not null default '{}'::jsonb check (jsonb_typeof(theme) = 'object'),
  created_by  uuid references public.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists studio_shows_tenant on public.studio_shows(tenant_id, updated_at desc);
create index if not exists studio_shows_created_by on public.studio_shows(created_by);

create table if not exists public.studio_songs (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  title       text not null check (length(title) between 1 and 160),
  author      text check (length(author) <= 160),
  copyright   text check (length(copyright) <= 300),
  licence_no  text check (length(licence_no) <= 60),
  lyrics      text not null default '' check (length(lyrics) <= 20000),
  sections    jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  created_by  uuid references public.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists studio_songs_tenant on public.studio_songs(tenant_id, title);
create index if not exists studio_songs_created_by on public.studio_songs(created_by);

create table if not exists public.studio_live (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  show_id           uuid references public.studio_shows(id) on delete set null,
  title             text not null check (length(title) between 1 and 160),
  code_hash         text not null,
  code_expires_at   timestamptz not null,
  max_cameras       int not null default 5 check (max_cameras between 1 and 5),
  approval_required boolean not null default true,
  status            text not null default 'live' check (status in ('live','ended')),
  state             jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object'),
  created_by        uuid references public.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  ended_at          timestamptz
);
create unique index if not exists studio_live_code on public.studio_live(code_hash) where status = 'live';
create index if not exists studio_live_tenant on public.studio_live(tenant_id, created_at desc);
create index if not exists studio_live_show on public.studio_live(show_id);
create index if not exists studio_live_created_by on public.studio_live(created_by);

create table if not exists public.studio_cameras (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  live_id     uuid not null references public.studio_live(id) on delete cascade,
  name        text not null check (length(name) between 1 and 60),
  token_hash  text not null unique,
  status      text not null default 'waiting' check (status in ('waiting','approved','refused','left')),
  facing      text not null default 'back' check (facing in ('front','back')),
  quality     text not null default 'medium' check (quality in ('low','medium','high')),
  device      text check (length(device) <= 200),
  joined_at   timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);
create index if not exists studio_cameras_live on public.studio_cameras(live_id, joined_at);
create index if not exists studio_cameras_tenant on public.studio_cameras(tenant_id);

create table if not exists public.studio_signals (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  live_id     uuid not null references public.studio_live(id) on delete cascade,
  camera_id   uuid not null references public.studio_cameras(id) on delete cascade,
  to_camera   boolean not null,
  kind        text not null check (kind in ('offer','answer','ice','bye','command')),
  body        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  check (octet_length(body::text) <= 20000)
);
create index if not exists studio_signals_live on public.studio_signals(live_id, id);
create index if not exists studio_signals_camera on public.studio_signals(camera_id, id);
create index if not exists studio_signals_tenant on public.studio_signals(tenant_id);

create table if not exists public.studio_tries (
  id   bigint generated always as identity primary key,
  ip   text not null,
  at   timestamptz not null default now()
);
create index if not exists studio_tries_ip on public.studio_tries(ip, at);

-- A camera, its messages and its session always belong to the same school.
create or replace function public.studio_same_tenant()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'studio_live' then
    if new.show_id is not null and not exists (select 1 from public.studio_shows s where s.id = new.show_id and s.tenant_id = new.tenant_id) then
      raise exception 'that presentation belongs to another school';
    end if;
  elsif tg_table_name = 'studio_cameras' then
    if not exists (select 1 from public.studio_live l where l.id = new.live_id and l.tenant_id = new.tenant_id) then
      raise exception 'that live session belongs to another school';
    end if;
  elsif tg_table_name = 'studio_signals' then
    if not exists (select 1 from public.studio_cameras c where c.id = new.camera_id and c.live_id = new.live_id and c.tenant_id = new.tenant_id) then
      raise exception 'that camera belongs to another session';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists studio_same_tenant on public.studio_live;
create trigger studio_same_tenant before insert or update on public.studio_live for each row execute function public.studio_same_tenant();
drop trigger if exists studio_same_tenant on public.studio_cameras;
create trigger studio_same_tenant before insert or update on public.studio_cameras for each row execute function public.studio_same_tenant();
drop trigger if exists studio_same_tenant on public.studio_signals;
create trigger studio_same_tenant before insert or update on public.studio_signals for each row execute function public.studio_same_tenant();

-- Row-level security: staff of the school only. Families and students see nothing.
do $$
declare t text;
begin
  foreach t in array array['studio_shows','studio_songs','studio_live','studio_cameras','studio_signals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_staff', t);
    execute format('create policy %I on public.%I for all using (tenant_id = (select public.my_tenant_id()) and (select public.is_staff())) with check (tenant_id = (select public.my_tenant_id()) and (select public.is_staff()))', t || '_staff', t);
  end loop;
end $$;
-- Codes and phone tokens are kept only as SHA-256 hashes of long random values, so a hash read by
-- the school's own staff cannot be turned back into a token. The server never sends them to a browser.

alter table public.studio_tries enable row level security;
revoke all on public.studio_tries from anon, authenticated;
