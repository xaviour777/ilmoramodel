-- Prinqo billing: Paid plan, Rs. 10 per enrolled student per month.
-- Model Science School: billing starts 2026-12-31, paid until 2027-01-31.
-- Safe to run twice: dates only move forward, the first payment is recorded once.

alter table public.schools
  add column if not exists billing_rate_paisa int not null default 1000,
  add column if not exists billing_started_on date,
  add column if not exists paid_until date;

create table if not exists public.prinqo_billing_payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  amount_paisa bigint not null check (amount_paisa >= 0),
  students_count int not null default 0 check (students_count >= 0),
  rate_paisa int not null default 1000 check (rate_paisa >= 0),
  period_start date not null,
  period_end date not null,
  method text not null default 'manual',
  reference text,
  note text,
  recorded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);
create index if not exists prinqo_billing_payments_school
  on public.prinqo_billing_payments (school_id, created_at desc);
alter table public.prinqo_billing_payments enable row level security;
drop policy if exists "billing read own school" on public.prinqo_billing_payments;
create policy "billing read own school" on public.prinqo_billing_payments
  for select to authenticated using (school_id = app.my_school());

-- Who may see and renew billing: the owner, or a principal who is also the owner.
create or replace function app.can_billing() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app.my_role() = 'owner', false)
      or exists (select 1 from public.schools s
                 where s.id = app.my_school() and s.owner_is_principal
                   and app.my_role() = 'principal')
$$;

create or replace function public.prinqo_billing_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.schools%rowtype; kids int;
begin
  if not app.can_billing() then raise exception 'Only the school owner can see billing.'; end if;
  select * into s from public.schools where id = app.my_school();
  if not found then raise exception 'School not found.'; end if;
  select count(*) into kids from public.students st
    join public.campuses c on c.id = st.campus_id
    where c.school_id = s.id and st.status = 'enrolled';
  return jsonb_build_object(
    'school_name', s.name, 'status', s.status, 'plan', s.plan,
    'rate_paisa', s.billing_rate_paisa, 'students', kids,
    'monthly_paisa', kids::bigint * s.billing_rate_paisa,
    'billing_started_on', s.billing_started_on, 'paid_until', s.paid_until,
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc)
      from (select id, amount_paisa, students_count, rate_paisa, period_start,
                   period_end, method, reference, note, created_at
            from public.prinqo_billing_payments where school_id = s.id
            order by created_at desc limit 24) p), '[]'::jsonb));
end $$;

-- Renew 1 month from the later of today and the current paid-until date.
-- Records the manual payment at the real enrolled student count.
create or replace function public.prinqo_billing_renew(
  p_method text default 'manual', p_reference text default null, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.schools%rowtype; kids int; start_on date; end_on date; amount bigint;
begin
  if not app.can_billing() then raise exception 'Only the school owner can renew billing.'; end if;
  select * into s from public.schools where id = app.my_school() for update;
  if not found then raise exception 'School not found.'; end if;
  select count(*) into kids from public.students st
    join public.campuses c on c.id = st.campus_id
    where c.school_id = s.id and st.status = 'enrolled';
  start_on := greatest(coalesce(s.paid_until, current_date), current_date);
  end_on := (start_on + interval '1 month')::date;
  amount := kids::bigint * s.billing_rate_paisa;
  update public.schools set status = 'active', plan = 'paid',
    billing_started_on = coalesce(billing_started_on, current_date),
    paid_until = end_on where id = s.id;
  insert into public.prinqo_billing_payments
    (school_id, amount_paisa, students_count, rate_paisa, period_start, period_end,
     method, reference, note, recorded_by)
  values (s.id, amount, kids, s.billing_rate_paisa, start_on, end_on,
    coalesce(nullif(trim(p_method), ''), 'manual'),
    nullif(trim(p_reference), ''), nullif(trim(p_note), ''), app.me());
  return jsonb_build_object('students', kids, 'amount_paisa', amount,
    'period_start', start_on, 'paid_until', end_on);
end $$;

revoke all on function public.prinqo_billing_status() from public, anon;
revoke all on function public.prinqo_billing_renew(text, text, text) from public, anon;
grant execute on function public.prinqo_billing_status() to authenticated;
grant execute on function public.prinqo_billing_renew(text, text, text) to authenticated;

-- Activate Model Science School now: Paid, Rs. 10 per kid, 1 month.
do $$
declare s public.schools%rowtype; kids int;
begin
  select * into s from public.schools
    where custom_domain = 'go.modelschool.edu.pk'
       or name ilike '%Model Science%'
    order by (custom_domain = 'go.modelschool.edu.pk') desc limit 1;
  if not found then raise exception 'Model Science School not found. Nothing changed.'; end if;
  select count(*) into kids from public.students st
    join public.campuses c on c.id = st.campus_id
    where c.school_id = s.id and st.status = 'enrolled';
  update public.schools set status = 'active', plan = 'paid',
    billing_rate_paisa = 1000,
    billing_started_on = coalesce(billing_started_on, date '2026-12-31'),
    paid_until = greatest(coalesce(paid_until, date '2027-01-31'), date '2027-01-31'),
    trial_ends_on = null
  where id = s.id;
  insert into public.prinqo_billing_payments
    (school_id, amount_paisa, students_count, rate_paisa, period_start, period_end, method, note)
  select s.id, kids::bigint * 1000, kids, 1000,
         date '2026-12-31', date '2027-01-31', 'manual',
         'Paid plan started. Rs. 10 per enrolled student for 1 month.'
  where not exists (select 1 from public.prinqo_billing_payments
    where school_id = s.id and period_start = date '2026-12-31'
      and period_end = date '2027-01-31');
  raise notice 'Paid plan active for %: % enrolled students, Rs. % for the month, paid until 2027-01-31.',
    s.name, kids, kids * 10;
end $$;
