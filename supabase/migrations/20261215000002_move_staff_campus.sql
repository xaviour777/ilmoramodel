-- Move a staff member to another campus of the same school (director only).
-- Their class-teacher, subject-teacher, timetable and coordinator links on the
-- old campus are cleared; attendance and salary history stay where they were.
create or replace function public.move_staff_campus(p_profile uuid, p_campus uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_old uuid;
  v_role text;
  v_ct int; v_ss int; v_tt int; v_co int;
begin
  if not app.is_owner() then
    raise exception 'Only the director (owner) can move staff between campuses.';
  end if;
  select p.campus_id, p.role::text into v_old, v_role
    from profiles p join campuses c on c.id = p.campus_id
   where p.id = p_profile and c.school_id = app.my_school();
  if v_old is null then raise exception 'Staff member not found in your school.'; end if;
  if v_role not in ('teacher', 'accountant', 'principal', 'driver') then
    raise exception 'Only staff can be moved.';
  end if;
  if not exists (select 1 from campuses where id = p_campus and school_id = app.my_school()) then
    raise exception 'Campus not in your school.';
  end if;
  if p_campus = v_old then return jsonb_build_object('moved', false); end if;

  update sections set class_teacher_id = null where class_teacher_id = p_profile and campus_id = v_old;
  get diagnostics v_ct = row_count;
  update section_subjects set teacher_id = null where teacher_id = p_profile and campus_id = v_old;
  get diagnostics v_ss = row_count;
  update timetable_slots set teacher_id = null where teacher_id = p_profile and campus_id = v_old;
  get diagnostics v_tt = row_count;
  delete from class_coordinators where profile_id = p_profile and campus_id = v_old;
  get diagnostics v_co = row_count;

  update profiles set campus_id = p_campus where id = p_profile;
  update staff_details set campus_id = p_campus where profile_id = p_profile;

  return jsonb_build_object('moved', true, 'class_teacher', v_ct, 'subjects', v_ss, 'periods', v_tt, 'coordinator', v_co);
end $$;

revoke all on function public.move_staff_campus(uuid, uuid) from public, anon;
grant execute on function public.move_staff_campus(uuid, uuid) to authenticated;
