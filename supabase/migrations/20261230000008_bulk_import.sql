-- Bulk import (Shahid, 2026-12-30): one Import screen for staff salaries and
-- student fees, from a CSV file or pasted Excel rows. Staff are ONE list for
-- the whole school (not split by campus): each person is matched by name
-- across every campus of the school, and every row carries a category,
-- Teaching Staff (the default) or Non-Teaching Staff, so totals can be seen
-- separately. Student fees are matched by name, narrowed by class, section
-- or family phone when given; students are never created by an import.
-- Safe to run more than once. The app works before this file runs: the
-- Import screen shows a notice and the templates still download; importing
-- itself needs this file. Run it in the Supabase SQL editor.

-- 1. Teaching / Non-Teaching category on the staff record.
alter table public.staff_details
  add column if not exists staff_category text not null default 'teaching'
    check (staff_category in ('teaching', 'non_teaching'));
comment on column public.staff_details.staff_category is
  'Teaching Staff or Non-Teaching Staff, for salary totals. Default teaching; the office marks the few non-teaching people at import time.';

-- 2. Fee columns the import writes, repeated here with "if not exists" so the
-- fee import also works if migration 20261230000002 has not run yet.
alter table public.students
  add column if not exists monthly_fee_paisa bigint not null default 0 check (monthly_fee_paisa >= 0),
  add column if not exists custom_fee boolean not null default false,
  add column if not exists custom_fee_reason text;
alter table public.families
  add column if not exists family_discount_percent numeric(5,2) not null default 0
    check (family_discount_percent >= 0 and family_discount_percent <= 100),
  add column if not exists discount_reason text,
  add column if not exists discount_set_by uuid references public.profiles(id) on delete set null,
  add column if not exists discount_set_at timestamptz;

-- 3. Audit trail: one row per import run, with the per-row result kept.
create table if not exists public.import_audit (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references public.schools(id) on delete cascade,
  campus_id uuid references public.campuses(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text,
  kind text not null check (kind in ('staff_salaries', 'student_fees')),
  row_count int not null default 0,
  total_paisa bigint not null default 0,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists import_audit_school_created
  on public.import_audit (school_id, created_at desc);
alter table public.import_audit enable row level security;
drop policy if exists "admins read import audit" on public.import_audit;
create policy "admins read import audit" on public.import_audit for select to authenticated
  using (app.is_admin() and (campus_id = app.my_campus()
         or (app.is_owner() and school_id = app.my_school())));
grant select on public.import_audit to authenticated;

-- 4. Helpers. Name matching ignores case, extra spaces and punctuation, so
-- "M. Ahmed", "m ahmed" and "M  Ahmed" are the same person.
create or replace function app.norm_name(p text) returns text
language sql immutable as $$
  select case
    when btrim(regexp_replace(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g')) = ''
      then lower(btrim(coalesce(p, '')))
    else btrim(regexp_replace(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g'))
  end
$$;

-- Who may import: the owner, or the principal of a school where the owner is
-- also the principal (the combined Director login). A plain principal of one
-- campus does not get to write salaries across the whole school.
create or replace function app.can_import() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if app.my_role() = 'owner' then return true; end if;
  if app.my_role() = 'principal' then
    return coalesce((select s.owner_is_principal
                       from public.campuses c
                       join public.schools s on s.id = c.school_id
                      where c.id = app.my_campus()), false);
  end if;
  return false;
end $$;

-- 5. Staff salary import. Rows: [{line, name, role, category,
-- monthly_salary (rupees), phone}]. Matched by name across the school;
-- more than one match is reported as ambiguous and nothing is written for
-- that row. No match creates the person on the caller campus (teacher
-- unless a valid role is given). Running the same file again changes
-- nothing and creates no duplicates. Nothing is ever deleted.
create or replace function public.import_staff_salaries(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_school uuid := app.my_school();
  v_campus uuid := app.my_campus();
  v_actor uuid := app.me();
  v_actor_name text;
  r jsonb;
  v_line int; v_name text; v_role text; v_cat text; v_salary bigint; v_phone text;
  v_matches uuid[]; v_profile uuid; v_p_campus uuid; v_old record;
  v_status text; v_note text;
  v_results jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_total bigint := 0; v_count int := 0;
begin
  if not app.can_import() then
    raise exception 'Only the Director (owner) can import salaries for the whole school.';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'No rows were sent.';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'Up to 1000 rows at a time. Split the list.';
  end if;
  select full_name into v_actor_name from public.profiles where id = v_actor;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_line := coalesce((r->>'line')::int, 0);
    v_name := btrim(coalesce(r->>'name', ''));
    v_role := lower(btrim(coalesce(r->>'role', '')));
    v_cat := lower(btrim(coalesce(r->>'category', '')));
    v_phone := nullif(btrim(coalesce(r->>'phone', '')), '');
    v_status := 'error'; v_note := ''; v_profile := null; v_p_campus := null;

    if v_cat in ('non_teaching', 'non-teaching', 'non teaching', 'nonteaching', 'nt') then
      v_cat := 'non_teaching';
    elsif v_cat in ('', 'teaching', 'teacher', 't') then
      v_cat := 'teaching';
    else
      v_cat := '';
    end if;

    begin
      v_salary := round(coalesce((r->>'monthly_salary')::numeric, -1)) * 100;
    exception when others then
      v_salary := -1;
    end;

    if v_name = '' then
      v_note := 'Name is empty.';
    elsif v_salary < 0 or v_salary > 200000000 then
      v_note := 'Monthly salary is not right. Write whole rupees, like 45000.';
    elsif v_cat = '' then
      v_note := 'Category must be Teaching or Non-Teaching.';
    elsif v_role <> '' and v_role not in ('teacher', 'accountant', 'driver', 'principal', 'owner') then
      v_note := 'Role must be teacher, accountant or driver, or left empty.';
    elsif app.norm_name(v_name) = any (v_seen) then
      v_note := 'Same name appears above in this file. Only the first row was used.';
    else
      v_seen := v_seen || app.norm_name(v_name);
      select array_agg(p.id) into v_matches
        from public.profiles p
        join public.campuses c on c.id = p.campus_id
       where c.school_id = v_school and p.is_active
         and p.role in ('owner', 'principal', 'accountant', 'teacher', 'driver')
         and app.norm_name(p.full_name) = app.norm_name(v_name);
      -- a phone number in the file can settle which of two same-name people it is
      if coalesce(array_length(v_matches, 1), 0) > 1 and v_phone is not null then
        select array_agg(p.id) into v_matches
          from public.profiles p
         where p.id = any (v_matches)
           and right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10)
             = right(regexp_replace(v_phone, '\D', '', 'g'), 10)
           and length(regexp_replace(v_phone, '\D', '', 'g')) >= 10;
      end if;

      if coalesce(array_length(v_matches, 1), 0) > 1 then
        v_status := 'ambiguous';
        v_note := array_length(v_matches, 1) || ' staff members have this name. Nothing was changed for this row. Add the mobile number to the file, or set the salary by hand.';
      elsif coalesce(array_length(v_matches, 1), 0) = 1 then
        v_profile := v_matches[1];
        select campus_id into v_p_campus from public.profiles where id = v_profile;
        select basic_salary_paisa, staff_category, designation into v_old
          from public.staff_details where profile_id = v_profile;
        insert into public.staff_details (profile_id, campus_id, basic_salary_paisa, staff_category, designation, updated_at)
        values (v_profile, v_p_campus, v_salary, v_cat, nullif(v_role, ''), now())
        on conflict (profile_id) do update set
          basic_salary_paisa = excluded.basic_salary_paisa,
          staff_category = excluded.staff_category,
          designation = case when coalesce(btrim(public.staff_details.designation), '') = ''
                             then excluded.designation else public.staff_details.designation end,
          campus_id = excluded.campus_id,
          updated_at = now();
        if v_old.basic_salary_paisa is not distinct from v_salary
           and v_old.staff_category is not distinct from v_cat then
          v_status := 'unchanged'; v_note := 'Already set to this salary and category.';
        else
          v_status := 'updated';
          v_note := case when v_old.basic_salary_paisa is null then 'Salary set.'
                         else 'Salary was Rs ' || to_char(v_old.basic_salary_paisa / 100, 'FM999,999,999') || '.' end;
        end if;
      else
        if v_role in ('principal', 'owner') then
          v_note := 'No staff member with this name, and a ' || v_role || ' is not created by import. Add the person first, then import again.';
        else
          insert into public.profiles (campus_id, role, full_name, phone)
          values (v_campus, coalesce(nullif(v_role, ''), 'teacher')::public.user_role, v_name, v_phone)
          returning id into v_profile;
          insert into public.staff_details (profile_id, campus_id, basic_salary_paisa, staff_category, designation, updated_at)
          values (v_profile, v_campus, v_salary, v_cat, nullif(v_role, ''), now());
          v_status := 'created';
          v_note := 'New staff member added on your campus. Add the mobile and login from Staff when ready.';
        end if;
      end if;
    end if;

    if v_status in ('created', 'updated', 'unchanged') then
      v_total := v_total + v_salary; v_count := v_count + 1;
    end if;
    v_results := v_results || jsonb_build_object(
      'line', v_line, 'name', v_name, 'status', v_status, 'note', v_note,
      'category', nullif(v_cat, ''), 'amount_paisa', case when v_salary >= 0 then v_salary else null end);
  end loop;

  insert into public.import_audit (school_id, campus_id, actor_id, actor_name, kind, row_count, total_paisa, detail)
  values (v_school, v_campus, v_actor, v_actor_name, 'staff_salaries', v_count, v_total, v_results);
  return jsonb_build_object('ok', true, 'results', v_results, 'count', v_count, 'total_paisa', v_total);
end $$;
revoke all on function public.import_staff_salaries(jsonb) from public, anon;
grant execute on function public.import_staff_salaries(jsonb) to authenticated;

-- 6. Student fee import. Rows: [{line, student_name, family_phone, class,
-- section, monthly_fee (rupees, may be empty), discount_percent (may be
-- empty), custom_fee (true/false/empty), reason}]. Matched by name across
-- the school, narrowed by class, section and family phone when given.
-- No match is an error row: students are never created by an import.
-- Running the same file again changes nothing.
create or replace function public.import_student_fees(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_school uuid := app.my_school();
  v_campus uuid := app.my_campus();
  v_actor uuid := app.me();
  v_actor_name text;
  r jsonb;
  v_line int; v_name text; v_phone text; v_class text; v_section text; v_reason text;
  v_fee bigint; v_discount numeric; v_custom boolean;
  v_matches uuid[]; v_student uuid; v_family uuid; v_old record; v_fam_old numeric;
  v_status text; v_note text; v_changed boolean;
  v_results jsonb := '[]'::jsonb;
  v_seen uuid[] := '{}';
  v_total bigint := 0; v_count int := 0;
begin
  if not app.can_import() then
    raise exception 'Only the Director (owner) can import student fees for the whole school.';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'No rows were sent.';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'Up to 1000 rows at a time. Split the list.';
  end if;
  select full_name into v_actor_name from public.profiles where id = v_actor;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_line := coalesce((r->>'line')::int, 0);
    v_name := btrim(coalesce(r->>'student_name', r->>'name', ''));
    v_phone := nullif(btrim(coalesce(r->>'family_phone', '')), '');
    v_class := nullif(btrim(coalesce(r->>'class', '')), '');
    v_section := nullif(btrim(coalesce(r->>'section', '')), '');
    v_reason := nullif(btrim(coalesce(r->>'reason', '')), '');
    v_status := 'error'; v_note := ''; v_student := null; v_family := null;
    v_fee := null; v_discount := null; v_custom := null;

    begin
      if nullif(btrim(coalesce(r->>'monthly_fee', '')), '') is not null then
        v_fee := round((r->>'monthly_fee')::numeric) * 100;
      end if;
      if nullif(btrim(coalesce(r->>'discount_percent', '')), '') is not null then
        v_discount := round((r->>'discount_percent')::numeric, 2);
      end if;
    exception when others then
      v_fee := -1;
    end;
    if lower(btrim(coalesce(r->>'custom_fee', ''))) in ('true', 'yes', 'y', '1') then v_custom := true;
    elsif lower(btrim(coalesce(r->>'custom_fee', ''))) in ('false', 'no', 'n', '0') then v_custom := false;
    end if;

    if v_name = '' then
      v_note := 'Student name is empty.';
    elsif v_fee is not null and (v_fee < 0 or v_fee > 10000000) then
      v_note := 'Monthly fee is not right. Write whole rupees, like 2100.';
    elsif v_discount is not null and (v_discount < 0 or v_discount > 100) then
      v_note := 'Discount percent must be between 0 and 100.';
    elsif v_fee is null and v_discount is null and v_custom is null then
      v_note := 'Nothing to set: give a monthly fee, a discount percent, or custom_fee yes/no.';
    else
      select array_agg(s.id) into v_matches
        from public.students s
        join public.campuses c on c.id = s.campus_id
        left join public.sections sec on sec.id = s.section_id
        left join public.classes cl on cl.id = sec.class_id
        left join public.families f on f.id = s.family_id
       where c.school_id = v_school and s.status = 'enrolled'
         and app.norm_name(s.full_name) = app.norm_name(v_name)
         and (v_class is null or app.norm_name(regexp_replace(coalesce(cl.name, ''), '^class\s+', '', 'i'))
                                = app.norm_name(regexp_replace(v_class, '^class\s+', '', 'i')))
         and (v_section is null or app.norm_name(coalesce(sec.name, '')) = app.norm_name(v_section))
         and (v_phone is null or right(regexp_replace(coalesce(f.phone, ''), '\D', '', 'g'), 10)
                                = right(regexp_replace(v_phone, '\D', '', 'g'), 10));

      if coalesce(array_length(v_matches, 1), 0) > 1 then
        v_status := 'ambiguous';
        v_note := array_length(v_matches, 1) || ' students match. Nothing was changed for this row. Add the class, section or family mobile to the file.';
      elsif coalesce(array_length(v_matches, 1), 0) = 0 then
        v_note := 'No enrolled student with this name. Students are not created by import; check the spelling or admit the child first.';
      else
        v_student := v_matches[1];
        if v_student = any (v_seen) then
          v_note := 'Same student appears above in this file. Only the first row was used.';
        else
          v_seen := v_seen || v_student;
          select monthly_fee_paisa, custom_fee, custom_fee_reason, family_id into v_old
            from public.students where id = v_student;
          v_family := v_old.family_id;
          select family_discount_percent into v_fam_old from public.families where id = v_family;
          v_changed := (v_fee is not null and v_old.monthly_fee_paisa is distinct from v_fee)
                    or (v_custom is not null and v_old.custom_fee is distinct from v_custom)
                    or (v_discount is not null and v_fam_old is distinct from v_discount);
          update public.students set
            monthly_fee_paisa = coalesce(v_fee, monthly_fee_paisa),
            custom_fee = coalesce(v_custom, custom_fee),
            custom_fee_reason = case
              when v_custom is true then coalesce(v_reason, custom_fee_reason)
              when v_custom is false then null
              else custom_fee_reason end
          where id = v_student;
          if v_discount is not null then
            update public.families set
              family_discount_percent = v_discount,
              discount_reason = coalesce(v_reason, discount_reason),
              discount_set_by = v_actor,
              discount_set_at = now()
            where id = v_family;
          end if;
          if v_changed then
            v_status := 'updated';
            v_note := 'Fee was Rs ' || to_char(coalesce(v_old.monthly_fee_paisa, 0) / 100, 'FM999,999,999') || '.';
          else
            v_status := 'unchanged'; v_note := 'Already set to these values.';
          end if;
        end if;
      end if;
    end if;

    if v_status in ('updated', 'unchanged') then
      v_total := v_total + coalesce(v_fee, 0); v_count := v_count + 1;
    end if;
    v_results := v_results || jsonb_build_object(
      'line', v_line, 'name', v_name, 'status', v_status, 'note', v_note,
      'amount_paisa', v_fee);
  end loop;

  insert into public.import_audit (school_id, campus_id, actor_id, actor_name, kind, row_count, total_paisa, detail)
  values (v_school, v_campus, v_actor, v_actor_name, 'student_fees', v_count, v_total, v_results);
  return jsonb_build_object('ok', true, 'results', v_results, 'count', v_count, 'total_paisa', v_total);
end $$;
revoke all on function public.import_student_fees(jsonb) from public, anon;
grant execute on function public.import_student_fees(jsonb) to authenticated;
