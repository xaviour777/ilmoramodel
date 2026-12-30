-- Date sheet like the old printed sheet: syllabus per paper, plus the
-- instructions and parent note printed under the table.
-- Safe to run twice. Code works before this runs (syllabus saving asks for it).
alter table public.exam_papers add column if not exists syllabus text;
alter table public.exams add column if not exists instructions text;
alter table public.exams add column if not exists parent_note text;
