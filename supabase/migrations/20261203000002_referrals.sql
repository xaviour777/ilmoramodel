-- Referrals and affiliates from the Prinqo AI website (footer → Refer a school).
-- A school owner, principal, teacher or influencer can refer another school (kind 'referral'),
-- or ask to join as an affiliate without a school yet (kind 'affiliate'). Both land in the same
-- list as demo requests, with who referred them, so the platform admin can follow up and later
-- reward the referrer.

alter table public.demo_requests
  add column if not exists kind text not null default 'demo',
  add column if not exists ref_name text,
  add column if not exists ref_phone text,
  add column if not exists ref_email text,
  add column if not exists ref_type text;
alter table public.demo_requests drop constraint if exists demo_requests_kind_check,
  add constraint demo_requests_kind_check check (kind in ('demo', 'referral', 'affiliate'));
alter table public.demo_requests drop constraint if exists demo_requests_ref_type_check,
  add constraint demo_requests_ref_type_check check (ref_type is null or ref_type in ('school_owner', 'principal', 'teacher', 'influencer', 'other'));

create or replace function public.demo_request(p jsonb, p_ip text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  ip text := md5(coalesce(p_ip, '') || ':demo');
  k text := coalesce(nullif(p->>'kind', ''), 'demo');
  mob text := app.pk_mobile(p->>'phone');
  sname text := left(btrim(coalesce(p->>'school_name', '')), 120);
  cname text := left(btrim(coalesce(p->>'contact_name', '')), 80);
  mail text := nullif(lower(left(btrim(coalesce(p->>'email', '')), 120)), '');
  rname text := nullif(left(btrim(coalesce(p->>'ref_name', '')), 80), '');
  rmob text := app.pk_mobile(p->>'ref_phone');
  rmail text := nullif(lower(left(btrim(coalesce(p->>'ref_email', '')), 120)), '');
  rtype text := nullif(p->>'ref_type', '');
  rid uuid;
begin
  if k not in ('demo', 'referral', 'affiliate') then return jsonb_build_object('error', 'kind'); end if;
  if k = 'affiliate' then
    -- the affiliate is the contact; a school is optional
    if length(sname) < 2 then sname := '(affiliate, no school yet)'; end if;
  elsif length(sname) < 2 then return jsonb_build_object('error', 'school');
  end if;
  if length(cname) < 2 then return jsonb_build_object('error', 'name'); end if;
  if mob is null then return jsonb_build_object('error', 'phone'); end if;
  if mail is not null and mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'email'); end if;
  if k = 'referral' then
    if rname is null or length(rname) < 2 then return jsonb_build_object('error', 'ref_name'); end if;
    if rmob is null then return jsonb_build_object('error', 'ref_phone'); end if;
    if rmob = mob then return jsonb_build_object('error', 'same_phone'); end if;
  end if;
  if rmail is not null and rmail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'email'); end if;
  if rtype is not null and rtype not in ('school_owner', 'principal', 'teacher', 'influencer', 'other') then rtype := 'other'; end if;
  if (select count(*) from demo_requests where ip_hash = ip and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('error', 'busy');
  end if;
  select id into rid from demo_requests where phone = '0' || substr(mob, 3) and kind = k and status in ('new', 'contacted')
    and created_at > now() - interval '1 day' order by created_at desc limit 1;
  if rid is not null then
    update demo_requests set school_name = sname, contact_name = cname, email = coalesce(mail, email),
      message = coalesce(nullif(left(btrim(coalesce(p->>'message', '')), 1000), ''), message), updated_at = now()
    where id = rid;
    return jsonb_build_object('ok', true);
  end if;
  insert into demo_requests (kind, school_name, contact_name, phone, email, city, students, campuses, message, preferred_time, source, ip_hash,
                             ref_name, ref_phone, ref_email, ref_type)
  values (k, sname, cname, '0' || substr(mob, 3), mail,
          nullif(left(btrim(coalesce(p->>'city', '')), 60), ''),
          nullif(left(btrim(coalesce(p->>'students', '')), 30), ''),
          case when coalesce(p->>'campuses', '') ~ '^\d{1,3}$' then (p->>'campuses')::int end,
          nullif(left(btrim(coalesce(p->>'message', '')), 1000), ''),
          nullif(left(btrim(coalesce(p->>'preferred_time', '')), 60), ''),
          nullif(left(btrim(coalesce(p->>'source', '')), 120), ''),
          ip,
          case when k = 'referral' then rname end,
          case when k = 'referral' then '0' || substr(rmob, 3) end,
          case when k = 'referral' then rmail end,
          case when k <> 'demo' then rtype end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.demo_request(jsonb, text) from public;
grant execute on function public.demo_request(jsonb, text) to anon, authenticated;

notify pgrst, 'reload schema';
