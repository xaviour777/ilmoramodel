-- Editable result card remarks.
-- One class remark per exam section (student_id is null), plus an optional
-- remark for one student. Blank in the app clears the row and the card uses
-- the automatic remark for the grade.
-- Safe to run twice. Code works before this runs: cards show automatic
-- remarks, and saving asks for this file.
create table if not exists public.result_remarks (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  section_id uuid not null references public.sections(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  remark text not null check (char_length(remark) between 1 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists result_remarks_class_once
  on public.result_remarks (exam_id, section_id)
  where student_id is null;

create unique index if not exists result_remarks_student_once
  on public.result_remarks (exam_id, section_id, student_id)
  where student_id is not null;

alter table public.result_remarks enable row level security;

drop policy if exists "staff read result remarks" on public.result_remarks;
create policy "staff read result remarks" on public.result_remarks for select to authenticated
  using (campus_id = app.my_campus() and app.is_staff());

drop policy if exists "families read own result remarks" on public.result_remarks;
create policy "families read own result remarks" on public.result_remarks for select to authenticated
  using (
    (student_id is null or student_id in (select app.my_students()))
    and exists (select 1 from public.exams e where e.id = exam_id and e.status = 'results')
  );

drop policy if exists "admin write result remarks" on public.result_remarks;
create policy "admin write result remarks" on public.result_remarks for all to authenticated
  using (campus_id = app.my_campus() and app.is_admin())
  with check (campus_id = app.my_campus() and app.is_admin());
