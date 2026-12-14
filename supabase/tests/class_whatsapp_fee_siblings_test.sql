-- WhatsApp mark, own monthly fee, join a sibling's family (20261214000001).
-- LOCAL Postgres only: shim, every migration, seed.sql, demo_users.sql, then this file.
\set ON_ERROR_STOP 1
grant usage on schema public, app to anon, authenticated;
grant all on all tables in schema public to authenticated;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), false); set role authenticated; end $$;
create temp table t as
  select s.id sec, s.campus_id camp, p.user_id uid, p.id pid from sections s join profiles p on p.campus_id = s.campus_id and p.role = 'teacher' and p.user_id is not null limit 1;
update sections set class_teacher_id = (select pid from t) where id = (select sec from t);
create temp table t2 as select s.id other from sections s where s.campus_id = (select camp from t) and s.id <> (select sec from t) and s.class_teacher_id is distinct from (select pid from t) limit 1;
grant select on t, t2 to authenticated;
-- an older brother in another class, entered by someone else with another mobile
insert into families (campus_id, name, phone) values ((select camp from t), 'Rashid family', '03211112222');
insert into students (campus_id, family_id, section_id, full_name, father_name, status)
  values ((select camp from t), (select id from families where name = 'Rashid family'), (select other from t2), 'Big Brother', 'Rashid Ali', 'enrolled');
select pg_temp.as_user((select uid from t));
create temp table kid as select class_add_student((select sec from t), 'Little Sister', 'Rashid Ali', '0300-9998887') id;
select class_set_whatsapp((select id from kid), 'whatsapp');
select 'family marked whatsapp' t, reminder_channel = 'whatsapp' ok from families f join students s on s.family_id = f.id where s.id = (select id from kid);
select class_set_whatsapp((select id from kid), 'sms');
select 'family marked sms' t, reminder_channel = 'sms' ok from families f join students s on s.family_id = f.id where s.id = (select id from kid);
select class_set_fee((select id from kid), 400);
select 'fee saved' t, monthly_fee_paisa = 40000 ok from students where id = (select id from kid);
select class_set_fee((select id from kid), null);
select 'fee cleared' t, monthly_fee_paisa is null ok from students where id = (select id from kid);
do $$ begin perform class_set_fee((select id from students where full_name = 'Big Brother'), 500); raise exception 'should have failed'; exception when others then if sqlerrm like 'should%' then raise; end if; end $$;
select 'other class fee refused' t, true ok;
select 'search by father' t, count(*) >= 1 ok from class_family_search((select sec from t), 'Rashid') where family_name = 'Rashid family';
select 'search by mobile end' t, count(*) = 1 ok from class_family_search((select sec from t), '1112222');
select 'search shows only last 4' t, phone_end = '2222' ok from class_family_search((select sec from t), '1112222');
create temp table oldfam as select family_id id from students where id = (select id from kid);
select 'join' t, class_join_family((select id from kid), (select id from families where name = 'Rashid family')) ok;
reset role;
select 'same family now' t, count(distinct family_id) = 1 ok from students where full_name in ('Big Brother', 'Little Sister');
select 'empty old family removed' t, not exists (select 1 from families where id = (select id from oldfam)) ok;
-- admission date and the teacher's photo upload
grant insert, select on storage.objects to authenticated;
select pg_temp.as_user((select uid from t));
create temp table kid2 as select class_add_student((select sec from t), 'Old Joiner', 'Z Father', '03005556667', null, '2019-01-01', null, '{"admitted_on":"2025-04-01"}'::jsonb) id;
reset role;
select 'admission date + year in ID' t, admitted_on = '2025-04-01' and admission_no like '%-25-%' ok from students where id = (select id from kid2);
select pg_temp.as_user((select uid from t));
insert into storage.objects (bucket_id, name) values ('photos', (select camp from t)::text || '/admission-test.jpg');
select 'teacher photo upload ok' t, true ok;
do $$ begin insert into storage.objects (bucket_id, name) values ('photos', gen_random_uuid()::text || '/admission-x.jpg'); raise exception 'should have failed'; exception when others then if sqlerrm like 'should%' then raise; end if; end $$;
select 'other campus folder refused' t, true ok;
reset role;
