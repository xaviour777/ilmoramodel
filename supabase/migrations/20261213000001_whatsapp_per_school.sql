-- WhatsApp per school: each school connects its own WhatsApp Business number (its own
-- Meta business account, "WABA"). Prinqo sends Meta its message templates, keeps their
-- approval status, records delivered/read ticks, and sends one absent message per family.

-- ---------- The school's connection ----------
alter table public.campus_settings
  add column if not exists whatsapp_waba_id text,
  add column if not exists whatsapp_display_number text,
  add column if not exists whatsapp_verified_name text,
  add column if not exists whatsapp_connected_at timestamptz,
  add column if not exists whatsapp_last_error text;
-- The Meta app's secret, so messages Meta sends to the webhook can be checked as genuine.
alter table public.campus_secrets add column if not exists whatsapp_app_secret text;

-- ---------- Messages: template blanks and ticks ----------
alter table public.messages
  add column if not exists params jsonb,
  add column if not exists template_name text,
  add column if not exists wa_message_id text,
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz;
create unique index if not exists messages_wa_message_id_key on public.messages (wa_message_id) where wa_message_id is not null;

-- ---------- Templates, per WhatsApp business account ----------
-- Meta approves a template for one business account only, so every school has its own rows.
create table if not exists public.wa_templates (
  id uuid primary key default gen_random_uuid(),
  waba_id text not null,
  kind text not null check (kind in ('absent', 'update')),
  name text not null,
  language text not null,
  category text,
  status text not null default 'PENDING',
  meta_id text,
  reason text,
  body text,
  updated_at timestamptz not null default now(),
  unique (waba_id, name, language)
);
alter table public.wa_templates enable row level security;
revoke all on public.wa_templates from anon;
drop policy if exists "admins read templates" on public.wa_templates;
create policy "admins read templates" on public.wa_templates for select to authenticated
  using (app.is_accounts() and exists (select 1 from public.campus_settings cs where cs.campus_id = app.my_campus() and cs.whatsapp_waba_id = wa_templates.waba_id));
drop policy if exists "admins write templates" on public.wa_templates;
create policy "admins write templates" on public.wa_templates for all to authenticated
  using (app.is_admin() and exists (select 1 from public.campus_settings cs where cs.campus_id = app.my_campus() and cs.whatsapp_waba_id = wa_templates.waba_id))
  with check (app.is_admin() and exists (select 1 from public.campus_settings cs where cs.campus_id = app.my_campus() and cs.whatsapp_waba_id = wa_templates.waba_id));

-- ---------- One number for every campus ----------
-- The owner (or a principal who owns the school) connects once and copies the number,
-- token and app secret to the school's other campuses.
create or replace function public.copy_whatsapp_to_my_campuses() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not app.is_owner() then
    raise exception 'Only the school owner can copy WhatsApp to every campus';
  end if;
  insert into campus_settings (campus_id, whatsapp_enabled, whatsapp_phone_number_id, whatsapp_template, whatsapp_template_lang,
                               whatsapp_waba_id, whatsapp_display_number, whatsapp_verified_name, whatsapp_connected_at, whatsapp_last_error, updated_by, updated_at)
  select c.id, s.whatsapp_enabled, s.whatsapp_phone_number_id, s.whatsapp_template, s.whatsapp_template_lang,
         s.whatsapp_waba_id, s.whatsapp_display_number, s.whatsapp_verified_name, s.whatsapp_connected_at, s.whatsapp_last_error, app.me(), now()
    from campuses c cross join campus_settings s
   where s.campus_id = app.my_campus() and c.school_id = app.my_school() and c.id <> app.my_campus()
  on conflict (campus_id) do update set
    whatsapp_enabled = excluded.whatsapp_enabled, whatsapp_phone_number_id = excluded.whatsapp_phone_number_id,
    whatsapp_template = excluded.whatsapp_template, whatsapp_template_lang = excluded.whatsapp_template_lang,
    whatsapp_waba_id = excluded.whatsapp_waba_id, whatsapp_display_number = excluded.whatsapp_display_number,
    whatsapp_verified_name = excluded.whatsapp_verified_name, whatsapp_connected_at = excluded.whatsapp_connected_at,
    whatsapp_last_error = excluded.whatsapp_last_error, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  insert into campus_secrets (campus_id, whatsapp_token, whatsapp_app_secret)
  select c.id, k.whatsapp_token, k.whatsapp_app_secret
    from campuses c cross join campus_secrets k
   where k.campus_id = app.my_campus() and c.school_id = app.my_school() and c.id <> app.my_campus()
  on conflict (campus_id) do update set whatsapp_token = excluded.whatsapp_token, whatsapp_app_secret = excluded.whatsapp_app_secret;
  return n;
end $$;
revoke all on function public.copy_whatsapp_to_my_campuses() from public, anon;
grant execute on function public.copy_whatsapp_to_my_campuses() to authenticated;

-- ---------- Absent message: one per family per day ----------
-- Brothers and sisters absent on the same day share one message. When a second class saves
-- attendance later, the waiting message is rewritten to name every absent child. A child
-- marked present again is taken out; if nobody is left, the waiting message is cancelled.
-- Once a message has gone, a child marked absent later gets a second message.
create or replace function public.queue_absent_messages(p_section uuid, p_date date) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int := 0;
  r record;
  kids jsonb;
  names text;
  k int;
  base text;
  open_id uuid;
  open_key text;
  i int;
  school text;
begin
  if not (app.is_admin() or app.teaches_section(p_section)) then
    raise exception 'Not your section';
  end if;
  if exists (select 1 from campus_settings where campus_id = app.my_campus() and not absent_alerts) then
    return 0;
  end if;
  select sc.name into school from sections sec join campuses cp on cp.id = sec.campus_id join schools sc on sc.id = cp.school_id where sec.id = p_section;

  for r in
    select distinct f.id as family_id, f.campus_id,
           app.mobile_pk(coalesce(f.reminder_phone, f.phone)) as phone,
           case when f.reminder_channel = 'sms' then 'sms' else 'whatsapp' end as channel
      from attendance a
      join students s on s.id = a.student_id
      join families f on f.id = s.family_id
     where a.section_id = p_section and a.date = p_date
  loop
    base := 'absent:f:' || r.family_id || ':' || p_date;
    -- waiting messages from before this change (one per child) make way for the family message
    update messages set status = 'cancelled'
     where family_id = r.family_id and kind = 'absent' and status = 'queued'
       and dedupe_key like 'absent:%:' || p_date and dedupe_key not like 'absent:f:%';

    -- this family's children absent that day, in any class, whose parents were not told yet
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'class', c.name || '-' || sec.name) order by s.full_name), '[]'::jsonb)
      into kids
      from attendance a
      join students s on s.id = a.student_id
      join sections sec on sec.id = a.section_id
      join classes c on c.id = sec.class_id
     where s.family_id = r.family_id and a.date = p_date and a.status = 'absent'
       and not exists (
         select 1 from messages m
          where m.family_id = r.family_id and m.kind = 'absent' and m.status = 'sent'
            and (m.dedupe_key = 'absent:' || s.id || ':' || p_date
                 or (m.dedupe_key like base || '%' and m.params -> 'students' @> jsonb_build_array(jsonb_build_object('id', s.id)))));

    -- the family's message that has not gone yet (base, then base:2, base:3 ...)
    open_id := null; open_key := null; i := 1;
    loop
      open_key := case when i = 1 then base else base || ':' || i end;
      select id into open_id from messages where dedupe_key = open_key and status <> 'sent';
      exit when open_id is not null
             or not exists (select 1 from messages where dedupe_key = open_key);
      i := i + 1;
    end loop;

    k := jsonb_array_length(kids);
    if k = 0 then
      if open_id is not null then
        update messages set status = 'cancelled' where id = open_id and status = 'queued';
      end if;
      continue;
    end if;
    if r.phone is null then continue; end if;

    select string_agg(x ->> 'name' || ' (' || (x ->> 'class') || ')', ', ') into names from jsonb_array_elements(kids) x;

    if open_id is not null then
      update messages set
        to_phone = r.phone, channel = r.channel,
        body = 'Assalam-o-Alaikum. ' || names || ' aaj ' || to_char(p_date, 'DD Mon') || ' ko school mein haazir nahi. Agar chhutti thi to class teacher ko bata dein. ' || coalesce(school, ''),
        params = jsonb_build_object('students', kids, 'names', names, 'date', to_char(p_date, 'DD Mon YYYY'), 'school', school),
        status = case when status = 'failed' then 'failed' else 'queued' end
       where id = open_id;
    else
      insert into messages (campus_id, family_id, channel, to_phone, body, kind, status, dedupe_key, params)
      values (r.campus_id, r.family_id, r.channel, r.phone,
              'Assalam-o-Alaikum. ' || names || ' aaj ' || to_char(p_date, 'DD Mon') || ' ko school mein haazir nahi. Agar chhutti thi to class teacher ko bata dein. ' || coalesce(school, ''),
              'absent', 'queued', open_key,
              jsonb_build_object('students', kids, 'names', names, 'date', to_char(p_date, 'DD Mon YYYY'), 'school', school));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.queue_absent_messages(uuid, date) from public, anon;
grant execute on function public.queue_absent_messages(uuid, date) to authenticated;
