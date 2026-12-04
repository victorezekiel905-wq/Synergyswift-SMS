-- Shared-cache versions (speed work, December 2026).
--
-- The app servers keep school-wide answers (timetable, classes, terms, settings, events, published
-- results) in memory for a short while, so a rush of identical requests reads the database once.
-- Whatever changes one of those tables bumps a version here, once per statement and school, and every
-- server looks for new versions about once a second and drops the answers that depend on them.
-- Changes made anywhere (any page, a background job, SQL run by hand) are seen by every server.
--
-- Only the servers (service role) read this table; nobody else can see or change it.

create table if not exists public.cache_versions (
  tenant_id   uuid not null,
  tbl         text not null,
  version     bigint not null default 1,
  changed_at  timestamptz not null default clock_timestamp(),
  primary key (tenant_id, tbl)
);
create index if not exists cache_versions_changed_at on public.cache_versions (changed_at);
alter table public.cache_versions enable row level security;
revoke all on public.cache_versions from anon, authenticated;
grant select on public.cache_versions to service_role;

-- One bump per statement and school (statement triggers with transition tables: a register of 40
-- students or an import of 1,000 rows is one write here, not 1,000).
create or replace function public.cache_bump() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cache_versions as v (tenant_id, tbl, version, changed_at)
  select distinct r.tenant_id, tg_table_name, 1, clock_timestamp() from changed_rows r where r.tenant_id is not null
  on conflict (tenant_id, tbl) do update set version = v.version + 1, changed_at = clock_timestamp();
  return null;
end $$;

-- Schools are keyed by their own id.
create or replace function public.cache_bump_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cache_versions as v (tenant_id, tbl, version, changed_at)
  select distinct r.id, 'tenants', 1, clock_timestamp() from changed_rows r
  on conflict (tenant_id, tbl) do update set version = v.version + 1, changed_at = clock_timestamp();
  return null;
end $$;

-- Grading parts belong to a school through their grading system, or a class's subject (migration 9200).
create or replace function public.cache_bump_components() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cache_versions as v (tenant_id, tbl, version, changed_at)
  select distinct coalesce(s.tenant_id, o.tenant_id), 'grading_schemes', 1, clock_timestamp()
  from changed_rows r left join public.grading_schemes s on s.id = r.scheme_id left join public.subject_offerings o on o.id = r.offering_id
  where coalesce(s.tenant_id, o.tenant_id) is not null
  on conflict (tenant_id, tbl) do update set version = v.version + 1, changed_at = clock_timestamp();
  return null;
end $$;

-- Grade bands belong to a school through their grading system.
create or replace function public.cache_bump_grading() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cache_versions as v (tenant_id, tbl, version, changed_at)
  select distinct s.tenant_id, 'grading_schemes', 1, clock_timestamp()
  from changed_rows r join public.grading_schemes s on s.id = r.scheme_id
  on conflict (tenant_id, tbl) do update set version = v.version + 1, changed_at = clock_timestamp();
  return null;
end $$;

do $$
declare
  t text;
  watched text[] := array['tenant_settings','class_groups','subjects','subject_offerings','departments','school_sections','users','students',
                          'academic_sessions','terms','timetable_entries','timetable_periods','rooms','teacher_unavailability',
                          'school_events','event_responses','report_cards','grading_schemes'];
  fn text;
  ev text;
begin
  foreach t in array watched || array['tenants','grade_bands','grading_components'] loop
    if to_regclass('public.' || t) is null then continue; end if;   -- a table from an update not run yet
    fn := case t when 'tenants' then 'cache_bump_tenant' when 'grade_bands' then 'cache_bump_grading' when 'grading_components' then 'cache_bump_components' else 'cache_bump' end;
    foreach ev in array array['insert','update','delete'] loop
      execute format('drop trigger if exists %I on public.%I', 'cache_' || ev, t);
      execute format('create trigger %I after %s on public.%I referencing %s table as changed_rows for each statement execute function public.%I()',
                     'cache_' || ev, ev, t, case ev when 'delete' then 'old' else 'new' end, fn);
    end loop;
  end loop;
end $$;
