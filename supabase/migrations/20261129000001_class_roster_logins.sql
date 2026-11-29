-- Getting a school running fast:
--  1. a class teacher adds their own students (name, father, mobile, photo) from the phone;
--  2. the principal or class teacher makes every missing student and parent login for a
--     section in one go. The new passwords are returned once (for slips / WhatsApp) and are
--     never stored anywhere readable.
--
-- Logins: a parent signs in with the father's mobile (m92XXXXXXXXXX@phone.prinqo.app),
-- a student with their student ID, e.g. MS-0001 (s-ms-0001-<school>@id.prinqo.app).

-- Principal / owner, or the class teacher of that section.
create or replace function app.can_manage_section(p_section uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sections s join campuses c on c.id = s.campus_id
    where s.id = p_section and c.id = app.my_campus()
      and (app.is_admin() or s.class_teacher_id = app.me()))
$$;

-- An easy password to read out: four letters, a dash, four digits (abcd-2345).
create or replace function app.temp_password() returns text
language sql volatile set search_path = public, extensions as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz', 1 + (get_byte(b, i) % 23), 1), '') || '-' ||
         string_agg(substr('23456789', 1 + (get_byte(b, i + 4) % 8), 1), '')
  from (select extensions.gen_random_bytes(8) b) x, generate_series(0, 3) i
$$;

create or replace function app.student_login(p_code text, p_school uuid) returns text
language sql immutable set search_path = public as $$
  select 's-' || lower(regexp_replace(p_code, '[^A-Za-z0-9-]', '', 'g')) || '-' || left(replace(p_school::text, '-', ''), 6) || '@id.prinqo.app'
$$;

-- The login page turns a typed student ID into the login name on a school's own web address.
create or replace function public.student_login_for(p_domain text, p_code text) returns text
language sql stable security definer set search_path = public as $$
  select app.student_login(p_code, s.id) from schools s
  where s.custom_domain = lower(split_part(coalesce(p_domain, ''), ':', 1)) and s.status in ('active', 'trial')
$$;
grant execute on function public.student_login_for(text, text) to anon, authenticated;

-- 1. Class teacher adds a student. Siblings share a family by the father's mobile.
create or replace function public.class_add_student(p_section uuid, p_name text, p_father text, p_phone text,
  p_gender text default null, p_dob date default null, p_photo text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sec sections; fam uuid; ph text := app.mobile_pk(p_phone); roll int; sid uuid;
begin
  if not app.can_manage_section(p_section) then raise exception 'Only the class teacher or principal can add students to this class.'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Write the child''s name.'; end if;
  if ph is null then raise exception 'Write the father''s mobile number, like 03001234567.'; end if;
  select * into sec from sections where id = p_section;
  select f.id into fam from families f where f.campus_id = sec.campus_id and app.mobile_pk(f.phone) = ph limit 1;
  if fam is null then
    insert into families (campus_id, name, phone)
    values (sec.campus_id, coalesce(nullif(btrim(p_father), ''), btrim(p_name)) || ' family', '0' || substr(ph, 3))
    returning id into fam;
  end if;
  select coalesce(max(nullif(regexp_replace(roll_no, '\D', '', 'g'), '')::int), 0) + 1 into roll
    from students where section_id = p_section;
  insert into students (campus_id, family_id, section_id, full_name, father_name, gender, date_of_birth, photo_url, roll_no)
  values (sec.campus_id, fam, p_section, btrim(p_name), nullif(btrim(p_father), ''),
          nullif(lower(btrim(coalesce(p_gender, ''))), ''), p_dob, nullif(btrim(coalesce(p_photo, '')), ''), roll::text)
  returning id into sid;
  return sid;
end $$;
revoke all on function public.class_add_student(uuid, text, text, text, text, date, text) from public, anon;
grant execute on function public.class_add_student(uuid, text, text, text, text, date, text) to authenticated;

-- 2. Every missing login for one section. Returns only the logins made now, with their passwords.
create or replace function public.class_make_logins(p_section uuid)
returns table (student_id uuid, student_name text, roll_no text, kind text, name text, login text, password text, phone text)
language plpgsql security definer set search_path = public, extensions as $$
declare st record; sch uuid; uid uuid; prof uuid; pw text; lg text; ph text;
begin
  if not app.can_manage_section(p_section) then raise exception 'Only the class teacher or principal can make logins for this class.'; end if;
  select c.school_id into sch from sections s join campuses c on c.id = s.campus_id where s.id = p_section;
  for st in
    select s.id, s.full_name, s.roll_no, s.admission_no, s.profile_id, s.campus_id, s.family_id, s.father_name, f.phone fphone
    from students s join families f on f.id = s.family_id
    where s.section_id = p_section and s.status = 'enrolled'
    order by nullif(regexp_replace(coalesce(s.roll_no, ''), '\D', '', 'g'), '')::int nulls last, s.full_name
  loop
    -- the student
    if st.profile_id is null and coalesce(st.admission_no, '') <> '' then
      lg := app.student_login(st.admission_no, sch);
      if not exists (select 1 from auth.users where lower(email) = lg) then
        pw := app.temp_password();
        uid := app.make_login(lg, pw);
        insert into profiles (user_id, campus_id, role, full_name) values (uid, st.campus_id, 'student', st.full_name) returning id into prof;
        update students set profile_id = prof where id = st.id;
        student_id := st.id; student_name := st.full_name; roll_no := st.roll_no; kind := 'student';
        name := st.full_name; login := st.admission_no; password := pw; phone := null;
        return next;
      end if;
    end if;
    -- the parent (father's mobile), once per family
    ph := app.mobile_pk(st.fphone);
    if ph is not null and not exists (
        select 1 from family_guardians g join profiles p on p.id = g.profile_id
        where g.family_id = st.family_id and p.user_id is not null and p.is_active) then
      lg := app.phone_login(ph);
      select id into uid from auth.users where lower(email) = lg;
      pw := null;
      if uid is null then
        pw := app.temp_password();
        uid := app.make_login(lg, pw);
      end if;
      select id into prof from profiles where user_id = uid and is_active;
      if prof is null then
        insert into profiles (user_id, campus_id, role, full_name, phone)
        values (uid, st.campus_id, 'parent', coalesce(st.father_name, st.full_name || '''s parent'), '0' || substr(ph, 3))
        returning id into prof;
      elsif (select role from profiles where id = prof) <> 'parent' then
        continue;  -- this mobile already signs in as staff; leave it
      end if;
      insert into family_guardians (campus_id, family_id, profile_id, relation)
      values (st.campus_id, st.family_id, prof, 'father') on conflict (family_id, profile_id) do nothing;
      if pw is not null then
        student_id := st.id; student_name := st.full_name; roll_no := st.roll_no; kind := 'parent';
        name := coalesce(st.father_name, 'Parent'); login := '0' || substr(ph, 3); password := pw; phone := '0' || substr(ph, 3);
        return next;
      end if;
    end if;
  end loop;
end $$;
revoke all on function public.class_make_logins(uuid) from public, anon;
grant execute on function public.class_make_logins(uuid) to authenticated;

revoke execute on function app.temp_password() from public, anon, authenticated;
