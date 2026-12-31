-- Homework & Syllabus + School Calendar (Academics). Additive only; safe to run twice.
-- Reuses existing tables: homework (attachment_url already existed), holidays
-- (holiday/vacation/event), messages (WhatsApp/SMS outbox), syllabus_books/lessons
-- (the full lesson-plan roadmap stays as it is). Adds one small chapter tracker so a
-- teacher can add chapters and mark status without making a whole-year plan first,
-- and the principal gets one progress report per class and subject.

-- Attachment display name next to the existing homework.attachment_url
-- (the file itself goes to the existing public "photos" bucket, campus folder,
--  same pattern as entry-test papers; the URL is stored in attachment_url).
alter table public.homework add column if not exists attachment_name text;

-- Homework messages get their own kind in the existing outbox.
-- Code falls back to kind 'notice' until this runs, so nothing breaks before it.
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check
  check (kind in ('fee_reminder', 'notice', 'holiday', 'homework'));

-- ---------- Syllabus chapters (simple tracker) ----------
create table if not exists public.syllabus_chapters (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  chapter_no int not null check (chapter_no > 0),
  title text not null,
  pages text,
  status text not null default 'not_started'
    check (status in ('not_started', 'in_progress', 'done')),
  sort int not null default 0,
  created_by uuid references public.profiles(id) on delete set null default app.me(),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (class_id, subject_id, chapter_no)
);
create index if not exists syllabus_chapters_class_subject
  on public.syllabus_chapters (campus_id, class_id, subject_id, sort, chapter_no);

alter table public.syllabus_chapters enable row level security;

drop policy if exists "staff read syllabus chapters" on public.syllabus_chapters;
create policy "staff read syllabus chapters" on public.syllabus_chapters for select to authenticated
  using (campus_id = app.my_campus() and app.is_staff());

drop policy if exists "families read syllabus chapters" on public.syllabus_chapters;
create policy "families read syllabus chapters" on public.syllabus_chapters for select to authenticated
  using (class_id in (select s.class_id from public.sections s where s.id in (select app.my_sections())));

-- Principal/owner manage everything; a teacher manages chapters of a class+subject
-- they teach (same helper the syllabus roadmap uses).
drop policy if exists "teacher or admin write syllabus chapters" on public.syllabus_chapters;
create policy "teacher or admin write syllabus chapters" on public.syllabus_chapters for all to authenticated
  using (campus_id = app.my_campus() and (app.is_admin() or app.teaches_class_subject(class_id, subject_id)))
  with check (campus_id = app.my_campus() and (app.is_admin() or app.teaches_class_subject(class_id, subject_id)));

revoke all on public.syllabus_chapters from anon;
grant select, insert, update, delete on public.syllabus_chapters to authenticated;

-- One row per class+subject for the principal report.
create or replace view public.syllabus_chapter_progress with (security_invoker = true) as
  select campus_id, class_id, subject_id,
         count(*)::int as total,
         count(*) filter (where status = 'done')::int as done,
         count(*) filter (where status = 'in_progress')::int as in_progress,
         coalesce(max(chapter_no) filter (where status in ('in_progress', 'done')), 0) as at_chapter,
         max(chapter_no) as chapters,
         max(updated_at) as updated_at
  from public.syllabus_chapters group by campus_id, class_id, subject_id;
revoke all on public.syllabus_chapter_progress from anon;
grant select on public.syllabus_chapter_progress to authenticated;

-- Calendar awareness helper: is this campus closed (holiday/vacation) on a date?
-- Events do not close the school. Used by the homework due-date warning; attendance
-- and timetable screens can call the same function later without new tables.
create or replace function public.school_closed_on(p_campus uuid, p_date date)
returns table (title text, kind text)
language sql stable security definer set search_path = public as $$
  select h.title, h.kind from public.holidays h
  where h.campus_id = p_campus and h.kind in ('holiday', 'vacation')
    and h.starts_on <= p_date and h.ends_on >= p_date
  order by h.starts_on limit 1
$$;
revoke all on function public.school_closed_on(uuid, date) from public, anon;
grant execute on function public.school_closed_on(uuid, date) to authenticated;
