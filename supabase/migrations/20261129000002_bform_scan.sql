-- Scan B-form: the class teacher's "Add a child" can also save what the B-form says
-- (B-form number, father's CNIC, mother's name, religion, address). Same function, one more
-- optional argument; the family gets the address too when it has none.
drop function if exists public.class_add_student(uuid, text, text, text, text, date, text);
create or replace function public.class_add_student(p_section uuid, p_name text, p_father text, p_phone text,
  p_gender text default null, p_dob date default null, p_photo text default null, p_extra jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sec sections; fam uuid; ph text := app.mobile_pk(p_phone); roll int; sid uuid;
  x jsonb := coalesce(p_extra, '{}'::jsonb);
  bform text := nullif(regexp_replace(coalesce(x->>'b_form', ''), '[^0-9]', '', 'g'), '');
  addr text := nullif(btrim(coalesce(x->>'address', '')), '');
begin
  if not app.can_manage_section(p_section) then raise exception 'Only the class teacher or principal can add students to this class.'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Write the child''s name.'; end if;
  if ph is null then raise exception 'Write the father''s mobile number, like 03001234567.'; end if;
  select * into sec from sections where id = p_section;
  if bform is not null then
    if length(bform) <> 13 then raise exception 'The B-form number should have 13 digits.'; end if;
    bform := substr(bform, 1, 5) || '-' || substr(bform, 6, 7) || '-' || substr(bform, 13, 1);
    if exists (select 1 from students s join campuses c on c.id = s.campus_id
               where c.school_id = (select school_id from campuses where id = sec.campus_id)
                 and regexp_replace(coalesce(s.b_form, ''), '[^0-9]', '', 'g') = replace(bform, '-', '')) then
      raise exception 'A child with this B-form number is already in the school.';
    end if;
  end if;
  select f.id into fam from families f where f.campus_id = sec.campus_id and app.mobile_pk(f.phone) = ph limit 1;
  if fam is null then
    insert into families (campus_id, name, phone, address)
    values (sec.campus_id, coalesce(nullif(btrim(p_father), ''), btrim(p_name)) || ' family', '0' || substr(ph, 3), addr)
    returning id into fam;
  elsif addr is not null then
    update families set address = addr where id = fam and coalesce(address, '') = '';
  end if;
  select coalesce(max(nullif(regexp_replace(roll_no, '\D', '', 'g'), '')::int), 0) + 1 into roll
    from students where section_id = p_section;
  insert into students (campus_id, family_id, section_id, full_name, father_name, gender, date_of_birth, photo_url, roll_no,
                        b_form, father_cnic, mother_name, religion, address)
  values (sec.campus_id, fam, p_section, btrim(p_name), nullif(btrim(p_father), ''),
          nullif(lower(btrim(coalesce(p_gender, ''))), ''), p_dob, nullif(btrim(coalesce(p_photo, '')), ''), roll::text,
          bform, nullif(btrim(coalesce(x->>'father_cnic', '')), ''), nullif(btrim(coalesce(x->>'mother_name', '')), ''),
          nullif(btrim(coalesce(x->>'religion', '')), ''), addr)
  returning id into sid;
  return sid;
end $$;
revoke all on function public.class_add_student(uuid, text, text, text, text, date, text, jsonb) from public, anon;
grant execute on function public.class_add_student(uuid, text, text, text, text, date, text, jsonb) to authenticated;
