-- AI test maker (premium module "testmaker", switched on per school by Prinqo in Super admin).
-- It reuses paper checking: a test made from a lesson photo is an ordinary paper_test, so
-- printing, phone scanning, AI marks the teacher confirms and publishing all work as before.
-- Only additions: what the maker knows about the test, and which version (A or B) each child got.

alter table public.paper_tests add column if not exists maker jsonb;
-- maker = { chapter, topics[], language, difficulty, mcq_topics[], versions: bool,
--           b: { order: [original MCQ index for each printed position], opts: [[original option index for each printed letter]] } }

alter table public.paper_sheets add column if not exists version text not null default 'A';
alter table public.paper_sheets drop constraint if exists paper_sheets_version_check;
alter table public.paper_sheets add constraint paper_sheets_version_check check (version in ('A', 'B'));
