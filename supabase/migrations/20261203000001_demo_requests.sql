-- "Book a demo" from the Prinqo AI website.
-- The website form saves a request here; the platform admin sees it under Trials and setup,
-- calls the school, and "Create school" makes a brand-new empty school with its own campus and
-- logins (super_create_school). Every school's data is kept apart by campus_id and RLS, so
-- nothing from another school is copied or shown.

create table if not exists public.demo_requests (
  id uuid primary key default gen_random_uuid(),
  school_name text not null,
  contact_name text not null,
  phone text not null,                          -- 03001234567
  email text,
  city text,
  students text,                                -- "300-500", as the visitor wrote it
  campuses int,
  message text,
  preferred_time text,
  source text,                                  -- website page or utm, for the admin
  status text not null default 'new' check (status in ('new', 'contacted', 'approved', 'rejected')),
  admin_note text,
  school_id uuid references public.schools(id) on delete set null,
  ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists demo_requests_status on public.demo_requests (status, created_at desc);
create index if not exists demo_requests_ip on public.demo_requests (ip_hash, created_at);
alter table public.demo_requests enable row level security;
revoke all on public.demo_requests from anon, authenticated;
-- no policies: only the functions below read or write it

-- The website calls this (anon). Checks the fields and keeps one IP to 5 requests an hour.
-- The same phone within a day updates its open request instead of adding another.
create or replace function public.demo_request(p jsonb, p_ip text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  ip text := md5(coalesce(p_ip, '') || ':demo');
  mob text := app.pk_mobile(p->>'phone');
  sname text := left(btrim(coalesce(p->>'school_name', '')), 120);
  cname text := left(btrim(coalesce(p->>'contact_name', '')), 80);
  mail text := nullif(lower(left(btrim(coalesce(p->>'email', '')), 120)), '');
  rid uuid;
begin
  if length(sname) < 2 then return jsonb_build_object('error', 'school'); end if;
  if length(cname) < 2 then return jsonb_build_object('error', 'name'); end if;
  if mob is null then return jsonb_build_object('error', 'phone'); end if;
  if mail is not null and mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'email'); end if;
  if (select count(*) from demo_requests where ip_hash = ip and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('error', 'busy');
  end if;
  select id into rid from demo_requests where phone = '0' || substr(mob, 3) and status in ('new', 'contacted') and created_at > now() - interval '1 day'
    order by created_at desc limit 1;
  if rid is not null then
    update demo_requests set school_name = sname, contact_name = cname, email = coalesce(mail, email),
      message = coalesce(nullif(left(btrim(coalesce(p->>'message', '')), 1000), ''), message), updated_at = now()
    where id = rid;
    return jsonb_build_object('ok', true);
  end if;
  insert into demo_requests (school_name, contact_name, phone, email, city, students, campuses, message, preferred_time, source, ip_hash)
  values (sname, cname, '0' || substr(mob, 3), mail,
          nullif(left(btrim(coalesce(p->>'city', '')), 60), ''),
          nullif(left(btrim(coalesce(p->>'students', '')), 30), ''),
          case when coalesce(p->>'campuses', '') ~ '^\d{1,3}$' then (p->>'campuses')::int end,
          nullif(left(btrim(coalesce(p->>'message', '')), 1000), ''),
          nullif(left(btrim(coalesce(p->>'preferred_time', '')), 60), ''),
          nullif(left(btrim(coalesce(p->>'source', '')), 120), ''),
          ip);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.demo_request(jsonb, text) from public;
grant execute on function public.demo_request(jsonb, text) to anon, authenticated;

-- Platform admin: the list, newest first.
create or replace function public.super_demo_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_super();
  return coalesce((select jsonb_agg(to_jsonb(d) - 'ip_hash' || jsonb_build_object('school', s.name) order by d.created_at desc)
    from (select * from demo_requests order by created_at desc limit 200) d left join schools s on s.id = d.school_id), '[]');
end $$;
revoke all on function public.super_demo_requests() from public, anon;
grant execute on function public.super_demo_requests() to authenticated;

-- Platform admin: mark contacted / rejected, or link the school made from it (approved).
create or replace function public.super_demo_set(p_id uuid, p_status text, p_note text default null, p_school uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require_super();
  if p_status not in ('new', 'contacted', 'approved', 'rejected') then raise exception 'Unknown status.'; end if;
  if p_status = 'approved' and (p_school is null or not exists (select 1 from schools where id = p_school)) then
    raise exception 'Create the school first.';
  end if;
  update demo_requests set status = p_status, admin_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), admin_note),
    school_id = coalesce(p_school, school_id), updated_at = now()
  where id = p_id;
  if not found then raise exception 'Request not found.'; end if;
  perform app.audit('demo request ' || p_status, p_school, jsonb_build_object('request', p_id));
end $$;
revoke all on function public.super_demo_set(uuid, text, text, uuid) from public, anon;
grant execute on function public.super_demo_set(uuid, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
