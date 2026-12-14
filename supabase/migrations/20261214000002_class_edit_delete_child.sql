-- Class teacher can fix a child entered by mistake (name, father, mobile, photo, dates, B-form
-- details) and delete a wrong entry. Only for their own class (or principal). Only adds.

-- A short record of every child deleted from a class, so the principal can see who removed whom.
create table if not exists public.student_deletions (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  full_name text not null,
  father_name text,
  admission_no text,
  section_id uuid references public.sections(id) on delete set null,
  deleted_by uuid references public.profiles(id) on delete set null,
  deleted_at timestamptz not null default now()
);
alter table public.student_deletions enable row level security;
drop policy if exists "admins read student deletions" on public.student_deletions;
create policy "admins read student deletions" on public.student_deletions for select to authenticated
  using (campus_id = app.my_campus() and app.is_admin());

create or replace function public.class_update_student(p_student uuid, p_name text, p_father text, p_phone text,
  p_gender text default null, p_dob date default null, p_photo text default null, p_extra jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare st students; x jsonb := coalesce(p_extra, '{}'::jsonb); ph text := app.mobile_pk(p_phone); fam families;
  bform text := nullif(regexp_replace(coalesce(x->>'b_form', ''), '[^0-9]', '', 'g'), '');
  joined date := case when coalesce(x->>'admitted_on', '') ~ '^\d{4}-\d{2}-\d{2}$' then (x->>'admitted_on')::date end;
begin
  select * into st from students where id = p_student;
  if st.id is null or not app.can_manage_section(st.section_id) then raise exception 'Only the class teacher or principal can change this child.'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Write the child''s name.'; end if;
  if ph is null then raise exception 'Write the father''s mobile number, like 03001234567.'; end if;
  if joined is not null and (joined > (now() at time zone 'Asia/Karachi')::date or joined < date '1990-01-01') then raise exception 'Check the admission date.'; end if;
  if bform is not null then
    if length(bform) <> 13 then raise exception 'The B-form number should have 13 digits.'; end if;
    bform := substr(bform, 1, 5) || '-' || substr(bform, 6, 7) || '-' || substr(bform, 13, 1);
    if exists (select 1 from students s join campuses c on c.id = s.campus_id
               where c.school_id = (select school_id from campuses where id = st.campus_id) and s.id <> st.id
                 and regexp_replace(coalesce(s.b_form, ''), '[^0-9]', '', 'g') = replace(bform, '-', '')) then
      raise exception 'Another child with this B-form number is already in the school.';
    end if;
  end if;
  -- the father's mobile belongs to the family; once the parent login is made it is the login, so it stays
  select * into fam from families where id = st.family_id;
  if app.mobile_pk(fam.phone) is distinct from ph then
    if exists (select 1 from family_guardians g join profiles p on p.id = g.profile_id where g.family_id = fam.id and p.role = 'parent') then
      raise exception 'The parent login is already made with the old mobile. Ask the office to change the mobile.';
    end if;
    update families set phone = '0' || substr(ph, 3) where id = fam.id;
  end if;
  update students set
    full_name = btrim(p_name), father_name = nullif(btrim(coalesce(p_father, '')), ''),
    gender = nullif(lower(btrim(coalesce(p_gender, ''))), ''), date_of_birth = p_dob,
    photo_url = coalesce(nullif(btrim(coalesce(p_photo, '')), ''), photo_url),
    admitted_on = coalesce(joined, admitted_on),
    b_form = bform,
    father_cnic = nullif(btrim(coalesce(x->>'father_cnic', '')), ''),
    mother_name = nullif(btrim(coalesce(x->>'mother_name', '')), ''),
    religion = nullif(btrim(coalesce(x->>'religion', '')), ''),
    address = nullif(btrim(coalesce(x->>'address', '')), '')
  where id = st.id;
end $$;
revoke all on function public.class_update_student(uuid, text, text, text, text, date, text, jsonb) from public, anon;
grant execute on function public.class_update_student(uuid, text, text, text, text, date, text, jsonb) to authenticated;

-- Deletes a child added by mistake, with their attendance and marks. Refused once a fee challan
-- or payment has this child on it (then the office marks the child as left instead).
create or replace function public.class_delete_student(p_student uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare st students; uid uuid;
begin
  select * into st from students where id = p_student;
  if st.id is null or not app.can_manage_section(st.section_id) then raise exception 'Only the class teacher or principal can delete this child.'; end if;
  if exists (select 1 from invoice_lines where student_id = st.id) then
    raise exception 'A fee challan already has this child on it, so it can''t be deleted. Ask the office to mark the child as left.';
  end if;
  insert into student_deletions (campus_id, full_name, father_name, admission_no, section_id, deleted_by)
  values (st.campus_id, st.full_name, st.father_name, st.admission_no, st.section_id, app.me());
  delete from students where id = st.id;
  -- the child's own login goes too
  if st.profile_id is not null then
    select user_id into uid from profiles where id = st.profile_id;
    begin
      delete from profiles where id = st.profile_id;
      if uid is not null then delete from auth.users where id = uid; end if;
    exception when others then null;  -- keep the login if something still points to it
    end;
  end if;
  -- an empty family with no money history goes too (with its parent link)
  if not exists (select 1 from students where family_id = st.family_id)
     and not exists (select 1 from invoices where family_id = st.family_id)
     and not exists (select 1 from payments where family_id = st.family_id)
     and not exists (select 1 from ledger_entries where family_id = st.family_id)
     and not exists (select 1 from payment_claims where family_id = st.family_id)
     and not exists (select 1 from online_payments where family_id = st.family_id) then
    delete from families where id = st.family_id;
  end if;
end $$;
revoke all on function public.class_delete_student(uuid) from public, anon;
grant execute on function public.class_delete_student(uuid) to authenticated;
