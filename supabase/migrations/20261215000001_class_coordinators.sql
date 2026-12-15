-- Class coordinators: a teacher (e.g. the college coordinator) looks after whole classes. For those
-- classes they get the class teacher's tools: students, attendance, marks, homework, fees due,
-- certificates; and a page with every section's class teacher, subject teachers and subjects.

create table if not exists public.class_coordinators (
  class_id uuid not null references public.classes(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (class_id, profile_id)
);
create index if not exists class_coordinators_profile on public.class_coordinators (profile_id);
alter table public.class_coordinators enable row level security;
drop policy if exists "staff read coordinators" on public.class_coordinators;
create policy "staff read coordinators" on public.class_coordinators for select to authenticated
  using (campus_id = app.my_campus() and app.is_staff());
grant select on public.class_coordinators to authenticated;

create or replace function app.coordinates_section(p_section uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sections s join public.class_coordinators cc on cc.class_id = s.class_id
                 where s.id = p_section and cc.profile_id = app.me())
$$;

-- same as before, plus the coordinator
create or replace function app.teaches_section(p_section uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sections s where s.id = p_section and s.class_teacher_id = app.me())
      or exists (select 1 from public.section_subjects ss where ss.section_id = p_section and ss.teacher_id = app.me())
      or exists (select 1 from public.timetable_slots t where t.section_id = p_section and t.teacher_id = app.me())
      or app.coordinates_section(p_section)
$$;

create or replace function app.can_manage_section(p_section uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sections s join campuses c on c.id = s.campus_id
    where s.id = p_section and c.id = app.my_campus()
      and (app.is_admin() or s.class_teacher_id = app.me() or app.coordinates_section(s.id)))
$$;

-- the principal sets which classes a person coordinates (an empty list removes them all)
create or replace function public.set_coordinator_classes(p_profile uuid, p_classes uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare v_campus uuid := app.my_campus(); n int;
begin
  if not app.is_admin() then raise exception 'Only the principal can choose coordinators.'; end if;
  if not exists (select 1 from profiles where id = p_profile and campus_id = v_campus and role in ('teacher', 'accountant', 'principal')) then
    raise exception 'Staff member not found on this campus.';
  end if;
  delete from class_coordinators where profile_id = p_profile and campus_id = v_campus;
  insert into class_coordinators (class_id, profile_id, campus_id)
  select c.id, p_profile, v_campus from classes c where c.id = any(coalesce(p_classes, '{}')) and c.campus_id = v_campus;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.set_coordinator_classes(uuid, uuid[]) from public, anon;
grant execute on function public.set_coordinator_classes(uuid, uuid[]) to authenticated;
