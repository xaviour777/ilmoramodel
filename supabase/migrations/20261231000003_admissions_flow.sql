-- Admissions flow: student phone on inquiry, entry-test marks, sample papers per class.
-- Safe to run twice. Additive only.
alter table public.admissions
  add column if not exists student_phone text,
  add column if not exists test_marks numeric,
  add column if not exists test_total numeric,
  add column if not exists test_result text;

create table if not exists public.entry_test_papers (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null,
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  file_url text not null,
  created_at timestamptz not null default now(),
  unique (campus_id, class_id)
);
alter table public.entry_test_papers enable row level security;
drop policy if exists "campus uses entry test papers" on public.entry_test_papers;
create policy "campus uses entry test papers" on public.entry_test_papers for all to authenticated
  using (campus_id = app.my_campus())
  with check (campus_id = app.my_campus());
