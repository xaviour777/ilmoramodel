-- One-click session setup for every campus of the school.
-- Sessions and terms are per campus (unique index one_current_session on
-- campus_id), and RLS only lets a login touch its own campus, so setting up
-- 2027 on Kids Campus never touched Boys/Girls/Kanganpur. This owner-only
-- function does all campuses in one go: creates the session where missing,
-- adds the three terms where missing, makes it current on each campus.
-- Old sessions stay as history; nothing is deleted. Safe to run twice.
create or replace function public.setup_session_all_campuses(
  p_name text, p_starts date, p_ends date, p_terms jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c record; sid uuid; t jsonb; result jsonb := '[]'::jsonb; made_terms int;
begin
  if not app.is_owner() then
    raise exception 'Only the school owner can set up a session for every campus';
  end if;
  if p_ends <= p_starts then
    raise exception 'The session end date must be after the start date';
  end if;
  for c in select id, name from campuses where school_id = app.my_school() order by name loop
    select id into sid from academic_sessions
      where campus_id = c.id and lower(trim(name)) = lower(trim(p_name))
      order by starts_on desc limit 1;
    if sid is null then
      insert into academic_sessions (campus_id, name, starts_on, ends_on, is_current)
      values (c.id, p_name, p_starts, p_ends, false) returning id into sid;
    end if;
    made_terms := 0;
    for t in select * from jsonb_array_elements(coalesce(p_terms, '[]'::jsonb)) loop
      if not exists (select 1 from terms where session_id = sid
                     and lower(trim(name)) = lower(trim(t->>'name'))) then
        insert into terms (campus_id, session_id, name, starts_on, ends_on, sort)
        values (c.id, sid, t->>'name', (t->>'starts_on')::date, (t->>'ends_on')::date,
                coalesce((t->>'sort')::int, 999));
        made_terms := made_terms + 1;
      end if;
    end loop;
    update academic_sessions set is_current = false
      where campus_id = c.id and is_current and id <> sid;
    update academic_sessions set is_current = true where id = sid;
    result := result || jsonb_build_object('campus', c.name, 'terms_added', made_terms);
  end loop;
  return result;
end $$;
revoke all on function public.setup_session_all_campuses(text, date, date, jsonb) from public, anon;
grant execute on function public.setup_session_all_campuses(text, date, date, jsonb) to authenticated;
