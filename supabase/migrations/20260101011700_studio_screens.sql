-- Presentation studio: other screens (an interactive flat panel, a smart TV, a second laptop, an
-- overflow room) that show what the console puts live, over the internet, when the projector cannot
-- be connected as an extended screen. The screen opens /screen in its own browser and types a code.
-- Only the server reads and writes these rows (service key); browsers never see them.

create table if not exists public.studio_screens (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  title            text not null default 'Presentation' check (length(title) between 1 and 160),
  code_hash        text not null,
  -- The key a paired screen keeps (long and random); lets it see this one session, nothing else.
  -- Every screen that types the code gets the same key, so it is kept as is (server-only table).
  view_key         text not null unique,
  program          jsonb not null default '{}'::jsonb check (jsonb_typeof(program) = 'object' and octet_length(program::text) <= 200000),
  school           jsonb not null default '{}'::jsonb,
  rev              bigint not null default 0,
  status           text not null default 'open' check (status in ('open','ended')),
  created_by       uuid references public.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  expires_at       timestamptz not null default now() + interval '24 hours',
  seen_at          timestamptz
);
create unique index if not exists studio_screens_code on public.studio_screens(code_hash) where status = 'open';
create index if not exists studio_screens_tenant on public.studio_screens(tenant_id, created_at desc);
create index if not exists studio_screens_created_by on public.studio_screens(created_by);

alter table public.studio_screens enable row level security;
revoke all on public.studio_screens from anon, authenticated;
