-- Class teacher, from My class → Students:
--   1. marks whether the child's home has WhatsApp (family's reminder_channel: whatsapp / sms;
--      'auto' stays "not asked yet"),
--   2. writes the child's own monthly fee (students.monthly_fee_paisa; empty = the class fee),
--   3. joins a child to a family that is already in the school (brothers and sisters),
--      so one parent login shows every child and one challan carries them all.
-- Only adds; nothing existing is dropped.

alter table public.students
  add column if not exists monthly_fee_paisa bigint check (monthly_fee_paisa is null or monthly_fee_paisa >= 0),
  add column if not exists monthly_fee_set_by uuid references public.profiles(id) on delete set null,
  add column if not exists monthly_fee_set_at timestamptz;

comment on column public.students.monthly_fee_paisa is
  'This child''s monthly fee in paisa, written by the class teacher or office. Null = the class''s monthly fee heads.';

-- ---------- 1. WhatsApp at home? ----------
create or replace function public.class_set_whatsapp(p_student uuid, p_channel text) returns void
language plpgsql security definer set search_path = public as $$
declare st students;
begin
  select * into st from students where id = p_student;
  if st.id is null or not app.can_manage_section(st.section_id) then
    raise exception 'Only the class teacher or principal can change this.';
  end if;
  if p_channel not in ('whatsapp', 'sms', 'auto') then raise exception 'Choose WhatsApp or SMS.'; end if;
  update families set reminder_channel = p_channel where id = st.family_id;
end $$;
revoke all on function public.class_set_whatsapp(uuid, text) from public, anon;
grant execute on function public.class_set_whatsapp(uuid, text) to authenticated;

-- ---------- 2. The child's monthly fee ----------
create or replace function public.class_set_fee(p_student uuid, p_rupees numeric) returns void
language plpgsql security definer set search_path = public as $$
declare st students;
begin
  select * into st from students where id = p_student;
  if st.id is null or not app.can_manage_section(st.section_id) then
    raise exception 'Only the class teacher or principal can change the fee.';
  end if;
  if p_rupees is not null and (p_rupees < 0 or p_rupees > 1000000) then raise exception 'Write the fee in rupees, like 2500.'; end if;
  update students set monthly_fee_paisa = case when p_rupees is null then null else round(p_rupees * 100)::bigint end,
                      monthly_fee_set_by = app.me(), monthly_fee_set_at = now()
   where id = p_student;
end $$;
revoke all on function public.class_set_fee(uuid, numeric) from public, anon;
grant execute on function public.class_set_fee(uuid, numeric) to authenticated;

-- ---------- 3. Brothers and sisters ----------
-- Families of this campus whose father's name, family name, mobile or a child's name matches.
-- Only the last 4 digits of the mobile come back.
create or replace function public.class_family_search(p_section uuid, p_q text)
returns table (family_id uuid, family_name text, father text, phone_end text, children text)
language plpgsql stable security definer set search_path = public as $$
declare camp uuid; q text := btrim(coalesce(p_q, '')); d text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  if not app.can_manage_section(p_section) then raise exception 'Only the class teacher or principal can do this.'; end if;
  if length(q) < 3 then return; end if;
  select campus_id into camp from sections where id = p_section;
  return query
    select f.id, f.name,
           (select s2.father_name from students s2 where s2.family_id = f.id and s2.father_name is not null limit 1),
           right(regexp_replace(coalesce(f.phone, ''), '\D', '', 'g'), 4),
           (select string_agg(s3.full_name || coalesce(' (' || k.name || '-' || sc.name || ')', ''), ', ' order by k.sort)
              from students s3 left join sections sc on sc.id = s3.section_id left join classes k on k.id = sc.class_id
             where s3.family_id = f.id and s3.status = 'enrolled')
      from families f
     where f.campus_id = camp
       and (f.name ilike '%' || q || '%'
            or (length(d) >= 4 and regexp_replace(coalesce(f.phone, '') || ' ' || coalesce(f.reminder_phone, ''), '\D', '', 'g') like '%' || d || '%')
            or exists (select 1 from students s where s.family_id = f.id
                        and (s.father_name ilike '%' || q || '%' or s.full_name ilike '%' || q || '%')))
     order by f.name
     limit 8;
end $$;
revoke all on function public.class_family_search(uuid, text) from public, anon;
grant execute on function public.class_family_search(uuid, text) to authenticated;

-- Moves the child into that family. The old family's parent login comes along (so that parent
-- sees all the children too). The old family is removed only when nothing is left in it
-- (no children, no challans, no payments); unpaid dues stay where they were.
create or replace function public.class_join_family(p_student uuid, p_family uuid) returns text
language plpgsql security definer set search_path = public as $$
declare st students; target families; old uuid;
begin
  select * into st from students where id = p_student;
  if st.id is null or not app.can_manage_section(st.section_id) then
    raise exception 'Only the class teacher or principal can do this.';
  end if;
  select * into target from families where id = p_family;
  if target.id is null or target.campus_id <> st.campus_id then raise exception 'That family is not in this campus.'; end if;
  old := st.family_id;
  if old = p_family then return 'Already in this family.'; end if;
  update students set family_id = p_family where id = p_student;
  insert into family_guardians (campus_id, family_id, profile_id, relation, is_fee_contact)
    select target.campus_id, p_family, g.profile_id, g.relation, false from family_guardians g where g.family_id = old
    on conflict (family_id, profile_id) do nothing;
  if not exists (select 1 from students where family_id = old)
     and not exists (select 1 from invoices where family_id = old)
     and not exists (select 1 from payments where family_id = old)
     and not exists (select 1 from ledger_entries where family_id = old)
     and not exists (select 1 from payment_claims where family_id = old)
     and not exists (select 1 from online_payments where family_id = old) then
    -- keep the message and call history: it moves with the child
    update messages set family_id = p_family where family_id = old;
    update fee_calls set family_id = p_family where family_id = old;
    update wa_flow_runs set family_id = p_family where family_id = old;
    delete from families where id = old;
    return 'Joined.';
  end if;
  return 'Joined. Old dues stay on the old family account.';
end $$;
revoke all on function public.class_join_family(uuid, uuid) from public, anon;
grant execute on function public.class_join_family(uuid, uuid) to authenticated;

-- ---------- 4. Add a child: admission date ----------
-- Same function as before; p_extra may now carry admitted_on (YYYY-MM-DD). The student ID
-- (MSS-26-0001) takes its year from this date. Empty = today.
create or replace function public.class_add_student(p_section uuid, p_name text, p_father text, p_phone text,
  p_gender text default null, p_dob date default null, p_photo text default null, p_extra jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sec sections; fam uuid; ph text := app.mobile_pk(p_phone); roll int; sid uuid;
  x jsonb := coalesce(p_extra, '{}'::jsonb);
  bform text := nullif(regexp_replace(coalesce(x->>'b_form', ''), '[^0-9]', '', 'g'), '');
  addr text := nullif(btrim(coalesce(x->>'address', '')), '');
  joined date := case when coalesce(x->>'admitted_on', '') ~ '^\d{4}-\d{2}-\d{2}$' then (x->>'admitted_on')::date end;
begin
  if joined is not null and (joined > (now() at time zone 'Asia/Karachi')::date or joined < date '1990-01-01') then
    raise exception 'Check the admission date.';
  end if;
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
                        b_form, father_cnic, mother_name, religion, address, admitted_on)
  values (sec.campus_id, fam, p_section, btrim(p_name), nullif(btrim(p_father), ''),
          nullif(lower(btrim(coalesce(p_gender, ''))), ''), p_dob, nullif(btrim(coalesce(p_photo, '')), ''), roll::text,
          bform, nullif(btrim(coalesce(x->>'father_cnic', '')), ''), nullif(btrim(coalesce(x->>'mother_name', '')), ''),
          nullif(btrim(coalesce(x->>'religion', '')), ''), addr,
          coalesce(joined, (now() at time zone 'Asia/Karachi')::date))
  returning id into sid;
  return sid;
end $$;
revoke all on function public.class_add_student(uuid, text, text, text, text, date, text, jsonb) from public, anon;
grant execute on function public.class_add_student(uuid, text, text, text, text, date, text, jsonb) to authenticated;

-- ---------- 5. Class teachers can upload the child's photo ----------
-- Before this only the office could upload into the photos bucket, so a teacher's
-- "Add a child" photo failed with "new row violates row-level security policy".
-- Teachers may only add new admission photos in their own campus folder.
drop policy if exists "staff upload admission photos" on storage.objects;
create policy "staff upload admission photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and app.is_staff()
              and (storage.foldername(name))[1] = app.my_campus()::text
              and name like '%/admission-%');
