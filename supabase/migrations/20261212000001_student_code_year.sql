-- Student IDs carry the year the child joined: MSS-26-0001, MSS-26-0002 … then MSS-27-0001 next year.
-- The number restarts each year; prefix + year + number is still unique in the school and never changes,
-- also when the child moves to a new class. IDs already given stay as they are.

alter table public.id_counters drop constraint if exists id_counters_kind_check;
alter table public.id_counters add constraint id_counters_kind_check
  check (kind in ('student', 'staff') or kind ~ '^student-[0-9]{2}$');

create or replace function app.next_student_code(p_campus uuid, p_on date) returns text
language plpgsql security definer set search_path = public as $$
declare sid uuid; pre text; yy text := to_char(p_on, 'YY'); n int;
begin
  select c.school_id, s.student_prefix into sid, pre
  from campuses c join schools s on s.id = c.school_id where c.id = p_campus;
  insert into id_counters (school_id, kind, last_value) values (sid, 'student-' || yy, 1)
  on conflict (school_id, kind) do update set last_value = id_counters.last_value + 1
  returning last_value into n;
  return pre || '-' || yy || '-' || lpad(n::text, 4, '0');
end $$;
revoke all on function app.next_student_code(uuid, date) from public, anon, authenticated;

create or replace function app.assign_student_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.admission_no is not null and new.admission_no <> '' then new.legacy_admission_no := coalesce(new.legacy_admission_no, new.admission_no); end if;
  new.admission_no := app.next_student_code(new.campus_id, coalesce(new.admitted_on, (now() at time zone 'Asia/Karachi')::date));
  return new;
end $$;

-- What the next new child will get (shown on the add-student forms).
create or replace function public.peek_student_code() returns text
language sql stable security definer set search_path = public as $$
  select s.student_prefix || '-' || to_char((now() at time zone 'Asia/Karachi')::date, 'YY') || '-' ||
         lpad((coalesce((select last_value from id_counters k where k.school_id = s.id
                         and k.kind = 'student-' || to_char((now() at time zone 'Asia/Karachi')::date, 'YY')), 0) + 1)::text, 4, '0')
  from schools s where s.id = app.my_school()
$$;
grant execute on function public.peek_student_code() to authenticated;
