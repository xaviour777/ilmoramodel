-- Staff QR gate attendance, late and leave rules per campus, and late/leave cuts on the salary.

-- 1. Check-in and check-out times on staff attendance (filled by the gate scan).
alter table public.staff_attendance
  add column if not exists check_in timestamptz,
  add column if not exists check_out timestamptz,
  add column if not exists late_minutes int not null default 0,
  add column if not exists source text,
  add column if not exists marked_by uuid references public.profiles(id) on delete set null;

-- 2. The campus rules: school start time, grace, how late is cut, paid leaves.
create table if not exists public.staff_rules (
  campus_id uuid primary key references public.campuses(id) on delete cascade,
  starts_at time not null default '08:00',
  grace_minutes int not null default 10 check (grace_minutes between 0 and 180),
  late_rule text not null default 'none' check (late_rule in ('none', 'per_minute', 'per_late', 'lates_to_day')),
  late_amount_paisa bigint not null default 0 check (late_amount_paisa >= 0),   -- Rs a minute, or Rs a late day
  lates_per_day int not null default 3 check (lates_per_day between 1 and 31),  -- every N lates = one day's pay
  half_day_minutes int check (half_day_minutes is null or half_day_minutes between 1 and 600), -- this late = half day cut
  paid_leaves int not null default 0 check (paid_leaves between 0 and 31),      -- leave days a month with no cut
  cut_absent boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.staff_rules enable row level security;
drop policy if exists "staff read staff rules" on public.staff_rules;
create policy "staff read staff rules" on public.staff_rules for select to authenticated
  using (campus_id = app.my_campus() and app.is_staff());
drop policy if exists "office manage staff rules" on public.staff_rules;
create policy "office manage staff rules" on public.staff_rules for all to authenticated
  using (campus_id = app.my_campus() and app.is_accounts())
  with check (campus_id = app.my_campus() and app.is_accounts());
grant select, insert, update, delete on public.staff_rules to authenticated;

-- 3. Late and leave lines on the salary.
alter table public.salary_payments
  add column if not exists late_days int not null default 0,
  add column if not exists late_minutes int not null default 0,
  add column if not exists late_cut_paisa bigint not null default 0,
  add column if not exists leave_days int not null default 0,
  add column if not exists leave_cut_paisa bigint not null default 0;

-- 4. Gate scan: the office scans a staff card (QR "MT-0022|Name" or the typed code).
--    First scan of the day = check in (present, or late past start + grace). A later scan = check out.
create or replace function public.staff_gate_scan(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_campus uuid := app.my_campus();
  v_code text := upper(trim(split_part(coalesce(p_code, ''), '|', 1)));
  v_now timestamptz := now();
  v_day date := (now() at time zone 'Asia/Karachi')::date;
  v_p record;
  v_rule public.staff_rules;
  v_late int;
  v_row public.staff_attendance;
begin
  if not app.is_accounts() then raise exception 'Only the office can scan staff cards.'; end if;
  if v_code = '' then return jsonb_build_object('ok', false, 'error', 'Empty code.'); end if;
  select id, full_name into v_p from public.profiles
   where campus_id = v_campus and is_active and role in ('owner', 'principal', 'teacher', 'accountant')
     and (upper(employee_code) = v_code or id::text = lower(v_code))
   limit 1;
  if v_p.id is null then return jsonb_build_object('ok', false, 'error', 'No staff member with card ' || v_code || ' on this campus.'); end if;

  select * into v_row from public.staff_attendance where profile_id = v_p.id and date = v_day;
  if v_row.id is null or v_row.check_in is null then
    select * into v_rule from public.staff_rules where campus_id = v_campus;
    v_late := greatest(0, floor(extract(epoch from (v_now - ((v_day + coalesce(v_rule.starts_at, '08:00'::time)) at time zone 'Asia/Karachi'))) / 60)::int);
    if v_late <= coalesce(v_rule.grace_minutes, 10) then v_late := 0; end if;
    insert into public.staff_attendance (campus_id, profile_id, date, status, check_in, late_minutes, source, marked_by)
    values (v_campus, v_p.id, v_day, case when v_late > 0 then 'late' else 'present' end::public.attendance_status, v_now, v_late, 'qr', app.me())
    on conflict (profile_id, date) do update set
      status = excluded.status, check_in = excluded.check_in, late_minutes = excluded.late_minutes,
      source = 'qr', marked_by = excluded.marked_by;
    return jsonb_build_object('ok', true, 'kind', 'in', 'name', v_p.full_name, 'late', v_late, 'at', v_now);
  end if;
  if v_row.check_out is null and v_now - v_row.check_in > interval '30 minutes' then
    update public.staff_attendance set check_out = v_now where id = v_row.id;
    return jsonb_build_object('ok', true, 'kind', 'out', 'name', v_p.full_name, 'at', v_now);
  end if;
  return jsonb_build_object('ok', true, 'kind', 'already', 'name', v_p.full_name, 'at', coalesce(v_row.check_out, v_row.check_in));
end $$;
revoke all on function public.staff_gate_scan(text) from public, anon;
grant execute on function public.staff_gate_scan(text) to authenticated;
