-- Checks for the live van map (20261130000004). Run on a LOCAL Postgres only, never on live:
-- the Supabase shim, every migration, seed.sql + seed_demo_all.sql, demo_users.sql (session_replication_role = replica), then this file.
-- Each check prints ok = t or a NOTICE "ok: ..."; any ERROR or ok = f is a failure.
\set ON_ERROR_STOP 1
grant usage on schema public, app to anon, authenticated;
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid::text, false); perform set_config('request.jwt.claims', json_build_object('sub', uid)::text, false); set role authenticated; end $$;
create temp table ids as select
  (select user_id from profiles where role = 'principal' limit 1) as principal,
  (select g.profile_id from family_guardians g join profiles p on p.id = g.profile_id where p.user_id is not null limit 1) as parent_profile,
  ((now() at time zone 'Asia/Karachi')::date) as d;
grant select on ids to authenticated, anon;

select 'M0 distance about 1.1 km' as test, round(app.dist_m(31.47, 74.27, 31.48, 74.27)) between 1100 and 1120 as ok;

-- a route with two stops; the parent's child rides from stop A (31.470, 74.270)
select pg_temp.as_user((select principal from ids));
insert into transport_routes (id, name) values ('00000000-0000-0000-0000-0000000c0001', 'Route M');
insert into transport_stops (id, route_id, name, sort, lat, lng) values
  ('00000000-0000-0000-0000-0000000c0002', '00000000-0000-0000-0000-0000000c0001', 'Stop A', 1, 31.470, 74.270),
  ('00000000-0000-0000-0000-0000000c0003', '00000000-0000-0000-0000-0000000c0001', 'Stop B', 2, 31.500, 74.300);
insert into profiles (id, campus_id, role, full_name, phone) values ('00000000-0000-0000-0000-0000000c0004', app.my_campus(), 'driver', 'Map Driver', '03001112233');
select public.set_driver_login('00000000-0000-0000-0000-0000000c0004', 'driver-pass-2');
insert into vans (id, name, seats, route_id, driver_profile_id) values ('00000000-0000-0000-0000-0000000c0005', 'Van M', 12, '00000000-0000-0000-0000-0000000c0001', '00000000-0000-0000-0000-0000000c0004');
create temp table rider as select s.id, s.family_id from students s join family_guardians g on g.family_id = s.family_id where g.profile_id = (select parent_profile from ids) and s.status = 'enrolled' limit 1;
grant select on rider to authenticated;
insert into van_students (van_id, student_id, stop_id) select '00000000-0000-0000-0000-0000000c0005', id, '00000000-0000-0000-0000-0000000c0002' from rider
  on conflict (student_id) do update set van_id = excluded.van_id, stop_id = excluded.stop_id;
select 'M1 nothing on the road yet' as test, jsonb_array_length(public.transport_live()) = 0 as ok;
reset role;

-- parent before the trip: not live, but the stop is known
select pg_temp.as_user((select user_id from profiles where id = (select parent_profile from ids)));
select 'M2 parent: not live before trip' as test, (public.my_child_bus_live((select id from rider))->>'live')::boolean = false and public.my_child_bus_live((select id from rider))->>'stop' = 'Stop A' as ok;
do $$ begin perform public.transport_live(); raise exception 'parent saw all vans!'; exception when others then if sqlerrm like 'Only the office%' then raise notice 'ok: parent cannot see all vans'; else raise; end if; end $$;
reset role;

-- driver starts the morning trip 3 km away: no alert yet
select pg_temp.as_user((select user_id from profiles where id = '00000000-0000-0000-0000-0000000c0004'));
select public.trip_start('00000000-0000-0000-0000-0000000c0005', 'morning', (select d from ids));
select public.trip_ping('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'morning', 31.497, 74.270, 10, 8);
select 'M3 far away: no alert' as test, count(*) = 0 as ok from public.trip_near('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'morning');
-- now 700 m from stop A: one alert, then never again on this trip
select public.trip_ping('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'morning', 31.4763, 74.270, 10, 8);
select 'M4 close: one alert for the child' as test, count(*) = 1 and min(minutes) between 1 and 5 as ok from public.trip_near('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'morning');
select 'M5 not sent twice' as test, count(*) = 0 as ok from public.trip_near('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'morning');
do $$ begin perform public.trip_near('00000000-0000-0000-0000-00000000aa05', (select d from ids), 'morning'); raise exception 'other van!'; exception when others then if sqlerrm like 'This is not your vehicle%' then raise notice 'ok: driver cannot ask about another van'; else raise; end if; end $$;
reset role;

-- parent while the trip is on: live spot, trail, distance and minutes
select pg_temp.as_user((select user_id from profiles where id = (select parent_profile from ids)));
select 'M6 parent sees van live' as test, (b->>'live')::boolean and (b->>'lat')::float = 31.4763 and jsonb_array_length(b->'trail') = 2
  and (b->>'dist_m')::int between 680 and 720 and (b->>'eta_min')::int >= 1 as ok from (select public.my_child_bus_live((select id from rider)) b) x;
select 'M7 not another family''s child' as test, public.my_child_bus_live((select s.id from students s where s.family_id <> (select family_id from rider) limit 1)) is null as ok;
reset role;

-- principal sees the van on the all-vans map with its route stops
select pg_temp.as_user((select principal from ids));
select 'M8 principal map' as test, jsonb_array_length(m) = 1 and m->0->>'name' = 'Van M' and jsonb_array_length(m->0->'stops') = 2 as ok from (select public.transport_live() m) x;
reset role;

-- afternoon: only children on board get "almost home"
select pg_temp.as_user((select user_id from profiles where id = '00000000-0000-0000-0000-0000000c0004'));
select public.trip_start('00000000-0000-0000-0000-0000000c0005', 'afternoon', (select d from ids));
select public.trip_ping('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'afternoon', 31.4740, 74.270, 10, 8);
select 'M9 afternoon: not on board, no alert' as test, count(*) = 0 as ok from public.trip_near('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'afternoon');
reset role;
-- the "not on board" call above sent nothing, so after boarding the child gets one alert
select pg_temp.as_user((select user_id from profiles where id = '00000000-0000-0000-0000-0000000c0004'));
select public.trip_mark('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'afternoon', (select id from rider), 'boarded');
select 'M10 afternoon: on board and close, one alert' as test, count(*) = 1 as ok from public.trip_near('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'afternoon');
-- trips end: nothing live
select public.trip_end('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'morning');
select public.trip_end('00000000-0000-0000-0000-0000000c0005', (select d from ids), 'afternoon');
reset role;
select pg_temp.as_user((select user_id from profiles where id = (select parent_profile from ids)));
select 'M11 hidden after the trip' as test, (public.my_child_bus_live((select id from rider))->>'live')::boolean = false and public.my_child_bus_live((select id from rider))->>'lat' is null as ok;
reset role;
