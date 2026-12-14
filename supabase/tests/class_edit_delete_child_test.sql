-- Edit and delete a child (20261214000002). LOCAL Postgres after class_whatsapp_fee_siblings_test.sql.
\set ON_ERROR_STOP 1
grant all on all tables in schema public to authenticated;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), false); set role authenticated; end $$;
create temp table t as
  select s.id sec, p.user_id uid from sections s join profiles p on p.id = s.class_teacher_id where p.role = 'teacher' and p.user_id is not null
   and exists (select 1 from students where full_name = 'Old Joiner' and section_id = s.id) limit 1;
grant select on t to authenticated;
select pg_temp.as_user((select uid from t));
create temp table k as select class_add_student((select sec from t), 'Wrong Nme', 'Fathr', '03017778889') id;
select class_update_student((select id from k), 'Right Name', 'Father', '03017778880', 'female', '2018-02-03', null, '{"admitted_on":"2026-04-01","mother_name":"Mum"}'::jsonb);
reset role;
select 'edited' t, full_name = 'Right Name' and gender = 'female' and mother_name = 'Mum' and admitted_on = '2026-04-01' ok from students where id = (select id from k);
select 'mobile fixed' t, f.phone = '03017778880' ok from students s join families f on f.id = s.family_id where s.id = (select id from k);
create temp table fam as select family_id id from students where id = (select id from k);
select pg_temp.as_user((select uid from t));
select class_delete_student((select id from k));
reset role;
select 'deleted' t, not exists (select 1 from students where id = (select id from k)) ok;
select 'empty family gone' t, not exists (select 1 from families where id = (select id from fam)) ok;
select 'logged' t, exists (select 1 from student_deletions where full_name = 'Right Name') ok;
