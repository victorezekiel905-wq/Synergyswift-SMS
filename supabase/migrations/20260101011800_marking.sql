-- Script marking (a module of its own): pen-and-paper scripts scanned by the teacher and marked by AI
-- against the marking guide (objective key and theory guide), fairly and not too strictly. The teacher
-- checks every mark before the scores go to the report card's score sheet.

create table if not exists public.marking_batches (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  title           text not null check (length(title) between 1 and 160),
  -- The exam in the system it follows, if any (its questions, key and guides make the marking guide).
  exam_id         uuid references public.exams(id) on delete set null,
  class_group_id  uuid references public.class_groups(id) on delete set null,
  subject_id      uuid references public.subjects(id) on delete set null,
  term_id         uuid references public.terms(id) on delete set null,
  component_id    uuid references public.grading_components(id) on delete set null,
  strictness      text not null default 'lenient' check (strictness in ('lenient','balanced','strict')),
  -- { items: [{ n, section, question, answer, marks, compulsory }], theory_best, notes }
  guide           jsonb not null default '{"items":[]}'::jsonb check (jsonb_typeof(guide) = 'object' and octet_length(guide::text) <= 400000),
  created_by      uuid references public.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create index if not exists marking_batches_tenant on public.marking_batches(tenant_id, created_at desc);
create index if not exists marking_batches_created_by on public.marking_batches(created_by);
create index if not exists marking_batches_exam on public.marking_batches(exam_id);
create index if not exists marking_batches_class on public.marking_batches(class_group_id);
create index if not exists marking_batches_subject on public.marking_batches(subject_id);
create index if not exists marking_batches_term on public.marking_batches(term_id);
create index if not exists marking_batches_component on public.marking_batches(component_id);

create table if not exists public.marking_scripts (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  batch_id      uuid not null references public.marking_batches(id) on delete cascade,
  student_id    uuid references public.students(id) on delete set null,
  student_name  text check (length(student_name) <= 160),
  -- Scanned pages in the private marking-scripts bucket: <tenant>/<batch>/<script>/<n>.<ext>
  pages         text[] not null default '{}',
  status        text not null default 'new' check (status in ('new','marked','checked','failed')),
  -- { items: [{ n, section, student_answer, score, max, why, should_have, found }], overall, unreadable }
  result        jsonb check (result is null or (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 200000)),
  score         numeric,
  max_score     numeric,
  error         text check (length(error) <= 1000),
  marked_at     timestamptz,
  checked_by    uuid references public.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists marking_scripts_student on public.marking_scripts(batch_id, student_id) where student_id is not null;
create index if not exists marking_scripts_batch on public.marking_scripts(batch_id, created_at);
create index if not exists marking_scripts_tenant on public.marking_scripts(tenant_id);
create index if not exists marking_scripts_student_id on public.marking_scripts(student_id);
create index if not exists marking_scripts_checked_by on public.marking_scripts(checked_by);

-- A script always belongs to its batch's school.
create or replace function public.marking_same_tenant()
returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from public.marking_batches b where b.id = new.batch_id and b.tenant_id = new.tenant_id) then
    raise exception 'that marking batch belongs to another school';
  end if;
  if new.student_id is not null and not exists (select 1 from public.students s where s.id = new.student_id and s.tenant_id = new.tenant_id) then
    raise exception 'that student belongs to another school';
  end if;
  return new;
end $$;
drop trigger if exists marking_same_tenant on public.marking_scripts;
create trigger marking_same_tenant before insert or update on public.marking_scripts for each row execute function public.marking_same_tenant();

-- Row-level security: teaching staff of the school. Families and students see nothing here
-- (they see the scores once the teacher sends them to the report card).
do $$
declare t text;
begin
  foreach t in array array['marking_batches','marking_scripts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_staff', t);
    execute format('create policy %I on public.%I for all using (tenant_id = (select public.my_tenant_id()) and (select public.is_staff())) with check (tenant_id = (select public.my_tenant_id()) and (select public.is_staff()))', t || '_staff', t);
  end loop;
end $$;

-- Scanned scripts: private; the server reads and writes them with the service key.
insert into storage.buckets (id, name, public) values ('marking-scripts', 'marking-scripts', false) on conflict (id) do nothing;
