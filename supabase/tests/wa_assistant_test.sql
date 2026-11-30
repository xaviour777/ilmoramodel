-- Checks for Prinqo on WhatsApp (20261130000005). Run on a LOCAL Postgres only, never on live:
-- the Supabase shim, every migration, seed.sql + seed_demo_all.sql, demo_users.sql (session_replication_role = replica), then this file.
\set ON_ERROR_STOP 1
alter role service_role bypassrls;  -- as on Supabase
grant usage on schema public, app to anon, authenticated, service_role;
grant all on all tables in schema public to authenticated, service_role;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid::text, false); perform set_config('request.jwt.claims', json_build_object('sub', uid)::text, false); set role authenticated; end $$;
create temp table ids as select
  (select campus_id from profiles where role = 'principal' and user_id is not null limit 1) as campus,
  (select id from profiles where role = 'principal' and user_id is not null limit 1) as principal,
  (select user_id from profiles where role = 'principal' and user_id is not null limit 1) as principal_user,
  (select id from profiles where role = 'teacher' and user_id is not null limit 1) as teacher,
  (select user_id from profiles where role = 'teacher' and user_id is not null limit 1) as teacher_user,
  (select id from profiles where role = 'parent' and user_id is not null limit 1) as parent;
grant select on ids to authenticated, service_role;
update profiles set phone = '0300-1112223' where id = (select principal from ids);
update profiles set phone = '+92 301 4445556' where id = (select teacher from ids);
update profiles set phone = '03027778889' where id = (select parent from ids);

select 'W1 phone forms' as test, app.pk_mobile('0300-1112223') = '923001112223' and app.pk_mobile('923001112223') = '923001112223' and app.pk_mobile('0092 300 1112223') = '923001112223' and app.pk_mobile('042-1234567') is null as ok;

set role service_role;
select 'W2 principal is staff' as test, (select who from wa_identify((select campus from ids), '923001112223')) = 'staff' as ok;
select 'W3 teacher is not staff here' as test, not exists (select 1 from wa_identify((select campus from ids), '923014445556') where who = 'staff') as ok;
select 'W4 parent is parent' as test, (select who from wa_identify((select campus from ids), '923027778889')) = 'parent' as ok;
select 'W5 stranger is nobody' as test, not exists (select 1 from wa_identify((select campus from ids), '923339990000')) as ok;
select 'W6 not on another campus' as test, not exists (select 1 from wa_identify(gen_random_uuid(), '923001112223')) as ok;
select 'W7 facts have school and fees, no people' as test, f ? 'school' and jsonb_typeof(f->'fees') = 'array' and not (f::text ~* '(phone|cnic|b_form)') as ok
  from (select wa_school_facts((select campus from ids)) f) x;
-- enquiry: saved once per phone, filled in on later messages
select wa_save_enquiry((select campus from ids), '923339990000', '', '', '', 'Fee kitni hai?');
select wa_save_enquiry((select campus from ids), '923339990000', 'Ahmed Khan', 'Ali', (select name from classes where campus_id = (select campus from ids) order by sort limit 1), 'Wants a visit');
select 'W8 one enquiry, filled in' as test, count(*) = 1 and min(child_name) = 'Ali' and min(guardian_name) = 'Ahmed Khan' and bool_and(applying_class_id is not null) and min(source) = 'whatsapp'
  and min(phone) = '03339990000' and min(notes) like '%Fee kitni%Wants a visit%' as ok
  from admissions where campus_id = (select campus from ids) and app.pk_mobile(phone) = '923339990000';
select 'W9 bad phone not saved' as test, wa_save_enquiry((select campus from ids), '12345', 'X', 'Y', '', '') is null as ok;
insert into wa_chats (campus_id, wa_msg_id, phone, who, direction, body) values ((select campus from ids), 'evo:1', '923339990000', 'public', 'in', 'hi');
do $$ begin insert into wa_chats (campus_id, wa_msg_id, phone, who, direction, body) values ((select campus from ids), 'evo:1', '923339990000', 'public', 'in', 'hi'); raise exception 'dup saved'; exception when unique_violation then raise notice 'ok: a retried webhook is saved once'; end $$;
reset role;

-- the app side: only the principal reads the log; nobody else can call the server functions
select pg_temp.as_user((select principal_user from ids));
select 'W10 principal reads log' as test, count(*) = 1 as ok from wa_chats;
select 'W11 principal cannot read pending' as test, count(*) = 0 as ok from wa_pending;
do $$ begin perform wa_identify((select campus from ids), '923001112223'); raise exception 'principal ran wa_identify'; exception when insufficient_privilege then raise notice 'ok: wa_identify is server-only'; end $$;
reset role;
select pg_temp.as_user((select teacher_user from ids));
select 'W12 teacher reads no log' as test, count(*) = 0 as ok from wa_chats;
do $$ begin perform wa_school_facts((select campus from ids)); raise exception 'teacher ran facts'; exception when insufficient_privilege then raise notice 'ok: facts are server-only'; end $$;
reset role;
