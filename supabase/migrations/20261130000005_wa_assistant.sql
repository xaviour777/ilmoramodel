-- Prinqo AI on WhatsApp.
-- Staff (principal, owner, accountant) message the school's WhatsApp number and Prinqo answers
-- from the school's own data, as that person, with the same permissions as the app. Actions such
-- as a holiday or a notice to parents are drafted first and done only after the person says "haan".
-- Anyone else who writes (new parents) gets the admissions helper, which answers from what the
-- principal wrote in "What Prinqo may tell new parents" and saves the enquiry in Admissions.

alter table public.campus_settings
  add column if not exists wa_bot_staff boolean not null default false,
  add column if not exists wa_bot_admissions boolean not null default false,
  add column if not exists wa_bot_info text;

-- every message in and out, for the principal's log and for a few turns of memory
create table if not exists public.wa_chats (
  id bigint generated always as identity primary key,
  campus_id uuid not null references public.campuses(id) on delete cascade,
  wa_msg_id text unique,                      -- the WhatsApp message id; a retried webhook is ignored
  phone text not null,                        -- 923001234567
  profile_id uuid references public.profiles(id) on delete set null,
  who text not null check (who in ('staff', 'parent', 'public')),
  direction text not null check (direction in ('in', 'out')),
  kind text not null default 'text' check (kind in ('text', 'voice')),
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists wa_chats_phone on public.wa_chats (campus_id, phone, created_at desc);
alter table public.wa_chats enable row level security;
drop policy if exists "admin reads bot chats" on public.wa_chats;
create policy "admin reads bot chats" on public.wa_chats for select to authenticated
  using (campus_id = app.my_campus() and app.is_admin());

-- one action waiting for "haan" per person; it expires after 30 minutes
create table if not exists public.wa_pending (
  campus_id uuid not null references public.campuses(id) on delete cascade,
  phone text not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  action jsonb not null,
  created_at timestamptz not null default now(),
  primary key (campus_id, phone)
);
alter table public.wa_pending enable row level security;
-- no policies: only the server (service key) uses it

-- 923001234567 from any way a Pakistani mobile is written, or null
create or replace function app.pk_mobile(p text) returns text language sql immutable as $$
  select case when d ~ '^3[0-9]{9}$' then '92' || d end
  from (select case
      when x like '0092%' then substr(x, 5)
      when x like '92%' and length(x) = 12 then substr(x, 3)
      when x like '0%' and length(x) = 11 then substr(x, 2)
      else x end as d
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as x) a) b
$$;

-- Who is writing to this campus's number: an active principal, owner or accountant of this campus
-- (an owner also for the other campuses of the school), else a parent of this campus, else nobody.
-- Only the server calls it.
create or replace function public.wa_identify(p_campus uuid, p_phone text)
returns table (profile_id uuid, user_id uuid, role text, full_name text, who text)
language sql stable security definer set search_path = public as $$
  (select p.id, p.user_id, p.role::text, p.full_name, 'staff'
     from profiles p
    where p.is_active and p.user_id is not null and app.pk_mobile(p.phone) = app.pk_mobile(p_phone)
      and p.role::text in ('principal', 'owner', 'accountant')
      and (p.campus_id = p_campus or (p.role::text = 'owner' and exists (
            select 1 from campuses a join campuses b on b.school_id = a.school_id where a.id = p.campus_id and b.id = p_campus)))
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

-- What the admissions helper may say: the principal's own text, the campus, classes and fees.
-- No student, parent or staff data. Only the server calls it.
create or replace function public.wa_school_facts(p_campus uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'school', s.name, 'campus', c.name, 'city', c.city,
    'info', cs.wa_bot_info,
    'classes', (select coalesce(jsonb_agg(cl.name order by cl.sort, cl.name), '[]') from classes cl where cl.campus_id = p_campus),
    'fees', (select coalesce(jsonb_agg(jsonb_build_object('class', x.cls, 'head', x.head, 'rupees', x.amt / 100, 'monthly', x.monthly) order by x.ord nulls last, x.cls, x.head), '[]')
             from (select cl.name as cls, cl.sort as ord, h.name as head, fs.amount_paisa as amt, fs.monthly
                     from fee_structures fs join classes cl on cl.id = fs.class_id join fee_heads h on h.id = fs.fee_head_id
                    where fs.campus_id = p_campus) x))
  from campuses c join schools s on s.id = c.school_id left join campus_settings cs on cs.campus_id = c.id
  where c.id = p_campus
$$;
revoke all on function public.wa_school_facts(uuid) from public, anon, authenticated;
grant execute on function public.wa_school_facts(uuid) to service_role;

-- A new parent's enquiry from WhatsApp, saved once per phone (a later message adds to the note).
create or replace function public.wa_save_enquiry(p_campus uuid, p_phone text, p_guardian text, p_child text, p_class text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare aid uuid; cid uuid; ph text := '0' || substr(app.pk_mobile(p_phone), 3);
begin
  if app.pk_mobile(p_phone) is null then return null; end if;
  select id into cid from classes where campus_id = p_campus and lower(name) = lower(trim(p_class)) limit 1;
  select id into aid from admissions where campus_id = p_campus and app.pk_mobile(phone) = app.pk_mobile(p_phone) and status = 'inquiry'
    order by created_at desc limit 1;
  if aid is null then
    insert into admissions (campus_id, child_name, guardian_name, phone, applying_class_id, status, notes, source)
    values (p_campus, coalesce(nullif(trim(p_child), ''), 'Not told yet'), coalesce(nullif(trim(p_guardian), ''), 'WhatsApp parent'), ph, cid, 'inquiry',
            left('WhatsApp: ' || coalesce(p_note, ''), 1000), 'whatsapp')
    returning id into aid;
  else
    update admissions set
      child_name = case when child_name = 'Not told yet' and nullif(trim(p_child), '') is not null then trim(p_child) else child_name end,
      guardian_name = case when guardian_name = 'WhatsApp parent' and nullif(trim(p_guardian), '') is not null then trim(p_guardian) else guardian_name end,
      applying_class_id = coalesce(applying_class_id, cid),
      notes = left(coalesce(notes, '') || case when nullif(trim(p_note), '') is not null then E'\n' || trim(p_note) else '' end, 2000)
    where id = aid;
  end if;
  return aid;
end $$;
revoke all on function public.wa_save_enquiry(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.wa_save_enquiry(uuid, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
