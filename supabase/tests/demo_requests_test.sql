-- Website demo request -> platform admin -> new empty school. Run on a fresh local db.
\set ON_ERROR_STOP 1
alter role service_role bypassrls;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000005a1', 'super@test') on conflict do nothing;
insert into super_admins (user_id) values ('00000000-0000-0000-0000-0000000005a1') on conflict do nothing;

-- D1 anon can file a request, bad fields are refused
set role anon;
select public.demo_request('{"school_name":"Al Noor School","contact_name":"Ahmed","phone":"0300-1112223","students":"300-500","message":"Fees and WhatsApp"}', '1.1.1.1')->>'ok' = 'true' as d1_ok \gset
select public.demo_request('{"school_name":"X","contact_name":"Ahmed","phone":"0300-1112223"}', '1.1.1.1')->>'error' = 'school' as d1_school \gset
select public.demo_request('{"school_name":"Al Noor","contact_name":"Ahmed","phone":"12345"}', '1.1.1.1')->>'error' = 'phone' as d1_phone \gset
select public.demo_request('{"school_name":"Al Noor","contact_name":"Ahmed","phone":"03001112223","email":"bad"}', '1.1.1.1')->>'error' = 'email' as d1_email \gset
-- D2 same phone again the same day updates, not a second row
select public.demo_request('{"school_name":"Al Noor School Lahore","contact_name":"Ahmed","phone":"923001112223"}', '2.2.2.2')->>'ok' = 'true' as d2_ok \gset
-- D3 anon cannot read the table or the admin list
do $$ begin perform 1 from demo_requests; raise exception 'D3 table readable'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.super_demo_requests(); raise exception 'D3 list readable'; exception when insufficient_privilege then null; end $$;
reset role;
select count(*) = 1 and max(school_name) = 'Al Noor School Lahore' and max(phone) = '03001112223' as d2_one from demo_requests \gset
select id as rid from demo_requests where phone = '03001112223' \gset

-- D4 five per IP per hour
set role anon;
select public.demo_request(jsonb_build_object('school_name','S'||i,'contact_name','N'||i,'phone','0300000000'||i), '9.9.9.9')->>'ok' from generate_series(1,5) i;
select public.demo_request('{"school_name":"Six","contact_name":"Six","phone":"03000000006"}', '9.9.9.9')->>'error' = 'busy' as d4_busy \gset
reset role;

-- D5 a signed-in non-super user cannot list or set
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff';
do $$ begin perform public.super_demo_requests(); raise exception 'D5 non-super listed'; exception when insufficient_privilege then null; end $$;
-- D6 super lists, cannot approve without a school, creates a school and approves
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000005a1';
select set_config('t.rid', :'rid', false);
select jsonb_array_length(public.super_demo_requests()) = 6 and not (public.super_demo_requests()->0 ? 'ip_hash') as d6_list \gset
do $$ begin perform public.super_demo_set(current_setting('t.rid')::uuid, 'approved'); raise exception 'D6 approved without school'; exception when raise_exception then if sqlerrm not like 'Create the school%' then raise; end if; end $$;
select public.super_create_school('{"name":"Al Noor School Lahore","principal_email":"alnoor@test.pk","principal_password":"Secret123!","principal_name":"Ahmed","trial_days":"14"}') as sid \gset
select public.super_demo_set(:'rid', 'approved', null, :'sid');
reset role;
select status = 'approved' and school_id = :'sid' as d6_linked from demo_requests where id = :'rid' \gset
-- D7 the new school is empty: own campus, no students/families copied
select (select count(*) from campuses where school_id = :'sid') = 1
   and (select count(*) from students s join campuses c on c.id = s.campus_id where c.school_id = :'sid') = 0
   and (select count(*) from classes k join campuses c on c.id = k.campus_id where c.school_id = :'sid') = 10 as d7_fresh \gset

select :'d1_ok'::bool and :'d1_school'::bool and :'d1_phone'::bool and :'d1_email'::bool and :'d2_ok'::bool and :'d2_one'::bool and :'d4_busy'::bool and :'d6_list'::bool and :'d6_linked'::bool and :'d7_fresh'::bool as all_pass \gset
\echo D1 :d1_ok :d1_school :d1_phone :d1_email  D2 :d2_ok :d2_one  D4 :d4_busy  D6 :d6_list :d6_linked  D7 :d7_fresh
\echo ALL :all_pass
