-- Audit fixes (28 Nov 2026).

-- 1. profiles is read on every page: evaluate auth.uid() once per query, not once per row.
alter policy "read own profile" on public.profiles using (user_id = (select auth.uid()));
alter policy "edit own profile" on public.profiles using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 2. the same unique index twice on homework_submissions (the constraint keeps its own)
drop index if exists public.homework_submissions_one;

-- 3. fixed search_path on the three functions the advisor flagged
alter function app.keep_student_code() set search_path = public;
alter function app.result_code(uuid, uuid) set search_path = public;
alter function app.school_prefixes() set search_path = public;

-- 4. event trigger function: nobody needs to call it through the API
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from anon, authenticated, public;
  end if;
end $$;

-- 5. per-person AI limit: the AI function counts each person's calls today
create index if not exists ai_usage_profile_at on public.ai_usage (profile_id, at);
