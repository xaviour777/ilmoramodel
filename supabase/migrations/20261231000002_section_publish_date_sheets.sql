-- Section-wise result publish + section-wise date sheets.
-- Safe to run twice. Additive only: no data is deleted.
-- Run this BEFORE publishing only one section (for example Nursery-Green).
-- Existing class date sheets stay as the shared sheet for every section of
-- that class until a section gets its own papers.

alter table public.exam_sections
  add column if not exists result_published_at timestamptz,
  add column if not exists result_published_by uuid references public.profiles(id) on delete set null,
  add column if not exists date_sheet_published_at timestamptz,
  add column if not exists date_instructions text,
  add column if not exists date_parent_note text;

alter table public.exam_papers
  add column if not exists section_id uuid references public.sections(id) on delete cascade;

-- Old rule was one paper per subject per class. New rule:
-- one shared class paper, plus one own paper per subject per section.
alter table public.exam_papers
  drop constraint if exists exam_papers_exam_id_class_id_subject_id_key;
create unique index if not exists exam_papers_class_subject_uidx
  on public.exam_papers (exam_id, class_id, subject_id)
  where section_id is null;
create unique index if not exists exam_papers_section_subject_uidx
  on public.exam_papers (exam_id, section_id, subject_id)
  where section_id is not null;
create index if not exists exam_papers_section_idx
  on public.exam_papers (exam_id, section_id);

-- Keep what parents could already see: exams already published stay
-- published for every section; date sheets already out stay out.
update public.exam_sections es
set result_published_at = coalesce(es.result_published_at, now())
from public.exams e
where e.id = es.exam_id and e.status = 'results';

update public.exam_sections es
set date_sheet_published_at = coalesce(es.date_sheet_published_at, now())
from public.exams e
where e.id = es.exam_id and e.status in ('date_sheet', 'marks_entry', 'results');
