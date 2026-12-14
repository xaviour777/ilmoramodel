-- 1. Class teacher sees which children in their class still owe fees (My class → Fees due).
-- 2. Director sees attendance of every campus on one screen (Attendance → All campuses).
-- 3. Brothers and sisters in different campuses of the same school are linked as one household:
--    each campus keeps its own family fee account, the parent login sees every child, and the
--    office sees the other campus's dues next to the family.
-- Only adds; nothing existing is dropped (class_family_search is re-made with one more column).

-- ---------- 1. Class dues ----------
create or replace function public.class_dues(p_section uuid)
returns table (student_id uuid, full_name text, roll_no text, family_id uuid, family_name text, phone text,
               balance_paisa bigint, unpaid_months int, oldest_month date, last_paid_on date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.can_manage_section(p_section) then raise exception 'Only the class teacher or principal can see this.'; end if;
  return query
    select s.id, s.full_name, s.roll_no, f.id, f.name, coalesce(f.reminder_phone, f.phone),
           b.balance_paisa,
           (select count(*)::int from invoices i where i.family_id = f.id
              and (select coalesce(sum(l.amount_paisa), 0) from invoice_lines l where l.invoice_id = i.id)
                > (select coalesce(sum(p.amount_paisa), 0) from payments p where p.invoice_id = i.id)),
           (select min(i.billing_month) from invoices i where i.family_id = f.id
              and (select coalesce(sum(l.amount_paisa), 0) from invoice_lines l where l.invoice_id = i.id)
                > (select coalesce(sum(p.amount_paisa), 0) from payments p where p.invoice_id = i.id)),
           (select max(p.received_at)::date from payments p where p.family_id = f.id)
      from students s
      join families f on f.id = s.family_id
      join family_balances b on b.family_id = f.id
     where s.section_id = p_section and s.status = 'enrolled' and b.balance_paisa > 0
     order by b.balance_paisa desc, s.full_name;
end $$;
revoke all on function public.class_dues(uuid) from public, anon;
grant execute on function public.class_dues(uuid) to authenticated;

-- ---------- 2. Attendance of every campus (director / owner) ----------
create or replace function public.owner_attendance_day(p_date date)
returns table (campus_id uuid, campus_name text, students int, sections int, sections_marked int,
               marked int, present int, absent int, late int, on_leave int, week_marked int, week_present int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_owner() then raise exception 'Only the director or owner can see every campus.'; end if;
  return query
    select c.id, c.name,
           (select count(*)::int from students s where s.campus_id = c.id and s.status = 'enrolled'),
           (select count(*)::int from sections x where x.campus_id = c.id
              and exists (select 1 from students s where s.section_id = x.id and s.status = 'enrolled')),
           (select count(distinct a.section_id)::int from attendance a where a.campus_id = c.id and a.date = p_date),
           (select count(*)::int from attendance a where a.campus_id = c.id and a.date = p_date),
           (select count(*)::int from attendance a where a.campus_id = c.id and a.date = p_date and a.status in ('present', 'late')),
           (select count(*)::int from attendance a where a.campus_id = c.id and a.date = p_date and a.status = 'absent'),
           (select count(*)::int from attendance a where a.campus_id = c.id and a.date = p_date and a.status = 'late'),
           (select count(*)::int from attendance a where a.campus_id = c.id and a.date = p_date and a.status = 'leave'),
           (select count(*)::int from attendance a where a.campus_id = c.id and a.date between p_date - 6 and p_date),
           (select count(*)::int from attendance a where a.campus_id = c.id and a.date between p_date - 6 and p_date and a.status in ('present', 'late'))
      from campuses c
     where c.school_id = app.my_school()
     order by c.name;
end $$;
revoke all on function public.owner_attendance_day(date) from public, anon;
grant execute on function public.owner_attendance_day(date) to authenticated;

-- ---------- 3. Households across campuses ----------
alter table public.families add column if not exists household_id uuid;
create index if not exists families_household_idx on public.families (household_id) where household_id is not null;
comment on column public.families.household_id is
  'Same value = one household with children in different campuses of the school. Each family keeps its own fee account.';

-- Search now also finds families in the school's other campuses (campus_name is null for this campus).
drop function if exists public.class_family_search(uuid, text);
create function public.class_family_search(p_section uuid, p_q text)
returns table (family_id uuid, family_name text, father text, phone_end text, children text, campus_name text)
language plpgsql stable security definer set search_path = public as $$
declare camp uuid; sch uuid; q text := btrim(coalesce(p_q, '')); d text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  if not app.can_manage_section(p_section) then raise exception 'Only the class teacher or principal can do this.'; end if;
  if length(q) < 3 then return; end if;
  select s.campus_id, c.school_id into camp, sch from sections s join campuses c on c.id = s.campus_id where s.id = p_section;
  return query
    select f.id, f.name,
           (select s2.father_name from students s2 where s2.family_id = f.id and s2.father_name is not null limit 1),
           right(regexp_replace(coalesce(f.phone, ''), '\D', '', 'g'), 4),
           (select string_agg(s3.full_name || coalesce(' (' || k.name || '-' || sc.name || ')', ''), ', ' order by k.sort)
              from students s3 left join sections sc on sc.id = s3.section_id left join classes k on k.id = sc.class_id
             where s3.family_id = f.id and s3.status = 'enrolled'),
           case when f.campus_id = camp then null else cc.name end
      from families f join campuses cc on cc.id = f.campus_id
     where cc.school_id = sch
       and (f.name ilike '%' || q || '%'
            or (length(d) >= 4 and regexp_replace(coalesce(f.phone, '') || ' ' || coalesce(f.reminder_phone, ''), '\D', '', 'g') like '%' || d || '%')
            or exists (select 1 from students s where s.family_id = f.id
                        and (s.father_name ilike '%' || q || '%' or s.full_name ilike '%' || q || '%')))
     order by (f.campus_id = camp) desc, f.name
     limit 10;
end $$;
revoke all on function public.class_family_search(uuid, text) from public, anon;
grant execute on function public.class_family_search(uuid, text) to authenticated;

-- Same campus: moves the child into that family (as before).
-- Other campus of the same school: links the two families as one household and shares the
-- parent logins both ways; the child and both fee accounts stay where they are.
create or replace function public.class_join_family(p_student uuid, p_family uuid) returns text
language plpgsql security definer set search_path = public as $$
declare st students; target families; src families; old uuid; hh uuid;
begin
  select * into st from students where id = p_student;
  if st.id is null or not app.can_manage_section(st.section_id) then
    raise exception 'Only the class teacher or principal can do this.';
  end if;
  select * into target from families where id = p_family;
  if target.id is null then raise exception 'Family not found.'; end if;
  old := st.family_id;
  if old = p_family then return 'Already in this family.'; end if;

  if target.campus_id <> st.campus_id then
    if not exists (select 1 from campuses a join campuses b on b.school_id = a.school_id
                    where a.id = st.campus_id and b.id = target.campus_id) then
      raise exception 'That family is not in this school.';
    end if;
    select * into src from families where id = old;
    hh := coalesce(src.household_id, target.household_id, gen_random_uuid());
    update families set household_id = hh
     where id in (old, p_family)
        or (src.household_id is not null and household_id = src.household_id)
        or (target.household_id is not null and household_id = target.household_id);
    insert into family_guardians (campus_id, family_id, profile_id, relation, is_fee_contact)
      select target.campus_id, p_family, g.profile_id, g.relation, false from family_guardians g where g.family_id = old
      on conflict (family_id, profile_id) do nothing;
    insert into family_guardians (campus_id, family_id, profile_id, relation, is_fee_contact)
      select src.campus_id, old, g.profile_id, g.relation, false from family_guardians g where g.family_id = p_family
      on conflict (family_id, profile_id) do nothing;
    return 'Linked with the family in ' || (select name from campuses where id = target.campus_id)
        || '. Each campus keeps its own fee account; the parent login shows every child.';
  end if;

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
    update messages set family_id = p_family where family_id = old;
    update fee_calls set family_id = p_family where family_id = old;
    update wa_flow_runs set family_id = p_family where family_id = old;
    update families set household_id = coalesce(households.h, families.household_id)
      from (select household_id as h from families where id = old) households where families.id = p_family;
    delete from families where id = old;
    return 'Joined.';
  end if;
  return 'Joined. Old dues stay on the old family account.';
end $$;
revoke all on function public.class_join_family(uuid, uuid) from public, anon;
grant execute on function public.class_join_family(uuid, uuid) to authenticated;

-- For the fee desk and Outstanding: the other-campus families linked to these families, with dues.
create or replace function public.household_dues(p_families uuid[])
returns table (family_id uuid, other_family uuid, campus_name text, other_name text, children text, balance_paisa bigint)
language sql stable security definer set search_path = public as $$
  select f.id, o.id, c.name, o.name,
         (select string_agg(s.full_name, ', ' order by s.full_name) from students s where s.family_id = o.id and s.status = 'enrolled'),
         (select coalesce(sum(l.amount_paisa), 0)::bigint from ledger_entries l where l.family_id = o.id)
    from families f
    join families o on o.household_id = f.household_id and o.id <> f.id and o.campus_id <> f.campus_id
    join campuses c on c.id = o.campus_id
   where f.id = any(p_families) and f.household_id is not null
     and c.school_id = app.my_school()
     and ((f.campus_id = app.my_campus() and app.is_staff()) or app.is_owner())
$$;
revoke all on function public.household_dues(uuid[]) from public, anon;
grant execute on function public.household_dues(uuid[]) to authenticated;
