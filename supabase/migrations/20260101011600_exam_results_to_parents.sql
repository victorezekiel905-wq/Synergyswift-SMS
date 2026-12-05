-- Exam results for parents: when a teacher releases an exam's results they can also show each
-- child's score to the child's parents (parent app and the parent link). Off until chosen, per exam.
alter table public.exams add column if not exists results_to_parents boolean not null default false;
-- When results were last sent out with a message, so a second send can say it was sent before.
alter table public.exams add column if not exists results_sent_at timestamptz;
