-- Class roster + bulk logins (20261129000001). LOCAL Postgres only: shim, every migration, seed.sql, demo_users.sql, then this file.
\set ON_ERROR_STOP 1
grant usage on schema public, app to anon, authenticated;
grant all on all tables in schema public to authenticated;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), false); set role authenticated; end $$;
-- a teacher who is class teacher of one section
create temp table t as
  select s.id sec, p.user_id uid, p.id pid from sections s join profiles p on p.campus_id = s.campus_id and p.role = 'teacher' and p.user_id is not null limit 1;
update sections set class_teacher_id = (select pid from t) where id = (select sec from t);
create temp table t2 as select s.id other from sections s where s.id <> (select sec from t) and (s.class_teacher_id is distinct from (select pid from t)) limit 1;
grant select on t, t2 to authenticated;
select pg_temp.as_user((select uid from t));
select 'add' t, class_add_student((select sec from t), 'Test Child', 'Test Father', '0333-1234567', 'boy', null, null) is not null ok;
select 'sibling same family' t, (select count(distinct family_id) = 1 from students where full_name in ('Test Child', 'Test Sister'))
  from (select class_add_student((select sec from t), 'Test Sister', 'Test Father', '+92 333 1234567', 'girl', null, null)) x;
select class_add_student((select sec from t), 'Test Bform', 'Test Father', '03331234567', 'boy', '2018-05-01', null,
        '{"b_form":"3520212345671","father_cnic":"35202-7654321-3","mother_name":"Test Mother","address":"Street 1"}'::jsonb) is not null added;
select 'b-form saved' t, b_form = '35202-1234567-1' and father_cnic = '35202-7654321-3' and mother_name = 'Test Mother' ok from students where full_name = 'Test Bform';
do $$ begin perform class_add_student((select sec from t), 'Dup', 'Y', '03331234567', null, null, null, '{"b_form":"35202-1234567-1"}'::jsonb); raise exception 'should have failed'; exception when others then if sqlerrm like 'should%' then raise; end if; end $$;
select 'duplicate b-form refused' t, true ok;
do $$ begin perform class_add_student((select other from t2), 'X', 'Y', '03331234567'); raise exception 'should have failed'; exception when others then if sqlerrm like 'should%' then raise; end if; end $$;
select 'other class refused' t, true ok;
create temp table out1 as select * from class_make_logins((select sec from t));
select 'logins made' t, count(*) filter (where kind = 'student') > 0 and count(*) filter (where kind = 'parent') > 0 ok from out1;
select 'one parent for siblings' t, count(*) = 1 ok from out1 where kind = 'parent' and login = '03331234567';
select 'password shape' t, bool_and(password ~ '^[a-z]{4}-[2-9]{4}$') ok from out1;
select 'second run makes nothing' t, count(*) = 0 ok from class_make_logins((select sec from t));
reset role;
select 'parent linked to both' t, count(*) = 3 ok from students s join family_guardians g on g.family_id = s.family_id join profiles p on p.id = g.profile_id
  where s.full_name in ('Test Child', 'Test Sister', 'Test Bform') and p.phone = '03331234567';
select 'student login works' t, exists (select 1 from auth.users u join profiles p on p.user_id = u.id join students s on s.profile_id = p.id
  where s.full_name = 'Test Child' and u.email like 's-%@id.prinqo.app' and u.encrypted_password = extensions.crypt((select password from out1 where student_name = 'Test Child' and kind = 'student'), u.encrypted_password)) ok;
