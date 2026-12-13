-- Prinqo on WhatsApp, version 2.
-- 1. Quick answers without AI: one call returns today's numbers (attendance, staff, fees,
--    defaulters, expenses) for the person's campus, or for every campus when they are the owner
--    or a principal who is also the owner (director).
-- 2. A few words of memory per person, so "aur kal?" or "Girls campus ka?" follows the last question.
-- 3. A switch for answering a voice note with a voice note.
-- 4. A principal who is also the owner is recognised on every campus number of the school.

alter table public.campus_settings
  add column if not exists wa_bot_voice boolean not null default true;

-- what the person asked last (topic, day range, campus), for follow-up questions; server only
create table if not exists public.wa_context (
  campus_id uuid not null references public.campuses(id) on delete cascade,
  phone text not null,
  topic text,
  period text,
  scope text,
  lang text,
  updated_at timestamptz not null default now(),
  primary key (campus_id, phone)
);
alter table public.wa_context enable row level security;
-- no policies: only the server (service key) uses it

create or replace function public.wa_identify(p_campus uuid, p_phone text)
returns table (profile_id uuid, user_id uuid, role text, full_name text, who text)
language sql stable security definer set search_path = public as $$
  (select p.id, p.user_id, p.role::text, p.full_name, 'staff'
     from profiles p
    where p.is_active and p.user_id is not null and app.pk_mobile(p.phone) = app.pk_mobile(p_phone)
      and p.role::text in ('principal', 'owner', 'accountant')
      and (p.campus_id = p_campus or (
            (p.role::text = 'owner' or (p.role::text = 'principal' and exists (
               select 1 from campuses a join schools s on s.id = a.school_id where a.id = p.campus_id and s.owner_is_principal)))
            and exists (select 1 from campuses a join campuses b on b.school_id = a.school_id where a.id = p.campus_id and b.id = p_campus)))
    order by (p.campus_id = p_campus) desc, case p.role::text when 'principal' then 0 when 'owner' then 1 else 2 end
    limit 1)
  union all
  (select p.id, p.user_id, p.role::text, p.full_name, 'parent'
     from profiles p
    where p.is_active and p.campus_id = p_campus and p.role::text = 'parent' and app.pk_mobile(p.phone) = app.pk_mobile(p_phone)
      and not exists (select 1 from profiles s where s.is_active and s.user_id is not null and app.pk_mobile(s.phone) = app.pk_mobile(p_phone)
                        and s.role::text in ('principal', 'owner', 'accountant') and s.campus_id = p_campus)
    limit 1)
  limit 1
$$;
revoke all on function public.wa_identify(uuid, text) from public, anon, authenticated;
grant execute on function public.wa_identify(uuid, text) to service_role;

-- Today's numbers for the WhatsApp assistant. Runs as the person (principal, owner, accountant).
-- p_day: the day for attendance; p_from..p_to: the days for money. p_all: every campus of the
-- school, allowed only for the owner (or a principal who is also the owner).
create or replace function public.wa_numbers(p_day date, p_from date, p_to date, p_all boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not app.is_accounts() then raise exception 'Only the principal, owner or accountant can see this.'; end if;
  if p_to < p_from or p_to - p_from > 400 then raise exception 'Bad dates.'; end if;
  select coalesce(jsonb_agg(x order by x->>'name'), '[]') into r from (
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'mine', c.id = app.my_campus(),
      'students', (select count(*) from students where campus_id = c.id and status = 'enrolled'),
      'att', (select jsonb_build_object(
                'marked', count(*),
                'present', count(*) filter (where status in ('present', 'late')),
                'absent', count(*) filter (where status = 'absent'),
                'late', count(*) filter (where status = 'late'),
                'leave', count(*) filter (where status = 'leave'))
              from attendance where campus_id = c.id and date = p_day),
      'sections', (select count(*) from sections where campus_id = c.id),
      'sections_marked', (select count(distinct section_id) from attendance where campus_id = c.id and date = p_day),
      'not_marked', (select coalesce(jsonb_agg(z.n order by z.n), '[]') from (
                       select cl.name || ' ' || se.name as n from sections se join classes cl on cl.id = se.class_id
                        where se.campus_id = c.id
                          and exists (select 1 from students st where st.section_id = se.id and st.status = 'enrolled')
                          and not exists (select 1 from attendance a where a.section_id = se.id and a.date = p_day)
                        order by cl.sort, cl.name, se.name limit 12) z),
      'absent_list', (select coalesce(jsonb_agg(z.n), '[]') from (
                       select st.full_name || ' (' || coalesce(cl.name || ' ' || se.name, '-') || ')' as n
                         from attendance a join students st on st.id = a.student_id
                         left join sections se on se.id = a.section_id left join classes cl on cl.id = se.class_id
                        where a.campus_id = c.id and a.date = p_day and a.status = 'absent'
                        order by cl.sort, cl.name, se.name, st.full_name limit 15) z),
      'staff', (select count(*) from profiles where campus_id = c.id and is_active and role in ('principal', 'accountant', 'teacher')),
      'staff_marked', (select count(*) from staff_attendance where campus_id = c.id and date = p_day),
      'staff_absent', (select coalesce(jsonb_agg(z.n order by z.n), '[]') from (
                       select p.full_name as n from staff_attendance sa join profiles p on p.id = sa.profile_id
                        where sa.campus_id = c.id and sa.date = p_day and sa.status = 'absent') z),
      'staff_late', (select coalesce(jsonb_agg(z.n order by z.n), '[]') from (
                       select p.full_name as n from staff_attendance sa join profiles p on p.id = sa.profile_id
                        where sa.campus_id = c.id and sa.date = p_day and sa.status = 'late') z),
      'staff_leave', (select coalesce(jsonb_agg(z.n order by z.n), '[]') from (
                       select distinct p.full_name as n from leave_requests l join profiles p on p.id = l.profile_id
                        where l.campus_id = c.id and l.status = 'approved' and p_day between l.from_on and l.to_on) z),
      'collected', (select coalesce(sum(amount_paisa), 0) from payments where campus_id = c.id
                      and (received_at at time zone 'Asia/Karachi')::date between p_from and p_to),
      'receipts', (select count(*) from payments where campus_id = c.id
                      and (received_at at time zone 'Asia/Karachi')::date between p_from and p_to),
      'by_mode', (select coalesce(jsonb_object_agg(m, s), '{}') from (
                    select mode::text m, sum(amount_paisa) s from payments where campus_id = c.id
                       and (received_at at time zone 'Asia/Karachi')::date between p_from and p_to group by 1) z),
      'outstanding', (select coalesce(sum(balance_paisa), 0) from family_balances where campus_id = c.id and balance_paisa > 0),
      'owing', (select count(*) from family_balances where campus_id = c.id and balance_paisa > 0),
      'top_owing', (select coalesce(jsonb_agg(jsonb_build_object('name', z.name, 'paisa', z.balance_paisa)), '[]') from (
                     select name, balance_paisa from family_balances where campus_id = c.id and balance_paisa > 0
                      order by balance_paisa desc limit 5) z),
      'expenses', (select coalesce(sum(amount_paisa), 0) from expenses where campus_id = c.id and not voided and spent_on between p_from and p_to),
      'leave_waiting', (select count(*) from leave_requests where campus_id = c.id and status = 'pending'),
      'enquiries', (select count(*) from admissions where campus_id = c.id
                      and (created_at at time zone 'Asia/Karachi')::date between p_from and p_to)
    ) x
    from campuses c
    where (p_all and app.is_owner() and c.school_id = app.my_school()) or c.id = app.my_campus()
  ) q;
  return r;
end $$;
revoke all on function public.wa_numbers(date, date, date, boolean) from public, anon;
grant execute on function public.wa_numbers(date, date, date, boolean) to authenticated;

notify pgrst, 'reload schema';
