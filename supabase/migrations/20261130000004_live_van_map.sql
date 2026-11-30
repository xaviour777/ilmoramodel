-- Live van map: a moving map for parents and the principal, how far the van is from the
-- child's stop, and one "the van is close" phone alert per child per trip.
-- Builds on 20261130000003_transport.sql (trip_positions, van_trips.last_lat/last_lng).

-- distance in metres between two points (haversine)
create or replace function app.dist_m(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(b_lat - a_lat) / 2), 2) +
    cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2)))
$$;

-- minutes to cover a straight-line distance: roads add about a third, and the van's recent
-- speed is used when it is moving (else 20 km/h, a fair town speed with stops)
create or replace function app.eta_min(p_dist double precision, p_speed real)
returns int language sql immutable as $$
  select greatest(1, ceil((p_dist * 1.3) / (case when p_speed is not null and p_speed > 2 then least(p_speed, 16) else 5.5 end) / 60))::int
$$;

-- the van's average speed (m/s) over its last few points of a trip
create or replace function app.trip_speed(p_trip uuid) returns real
language sql stable security definer set search_path = public as $$
  select avg(speed)::real from (select speed from trip_positions where trip_id = p_trip and speed is not null and at > now() - interval '5 minutes' order by at desc limit 6) x
$$;

-- where the van has been on this trip, newest last (at most 60 points, about the last 20 minutes)
create or replace function app.trip_trail(p_trip uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_array(round(lat::numeric, 6), round(lng::numeric, 6)) order by at), '[]')
  from (select lat, lng, at from trip_positions where trip_id = p_trip order by at desc limit 60) x
$$;

create table if not exists public.trip_near_alerts (
  trip_id uuid not null references public.van_trips(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (trip_id, student_id)
);
alter table public.trip_near_alerts enable row level security;
-- no policies: only the functions below read or write it

-- ---------- parent: light poll for the live map ----------
create or replace function public.my_child_bus_live(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v record; t record; d date := (now() at time zone 'Asia/Karachi')::date; dist double precision; sp real;
begin
  if p_student not in (select app.my_students()) then return null; end if;
  select vs.van_id, st.lat as stop_lat, st.lng as stop_lng, coalesce(st.name, vs.stop) as stop
    into v from van_students vs left join transport_stops st on st.id = vs.stop_id where vs.student_id = p_student;
  if v.van_id is null then return null; end if;
  select * into t from van_trips where van_id = v.van_id and date = d and status = 'open' and sharing order by started_at desc nulls last limit 1;
  if t.id is null or t.last_lat is null then
    return jsonb_build_object('live', false, 'stop', v.stop, 'stop_lat', v.stop_lat, 'stop_lng', v.stop_lng);
  end if;
  sp := app.trip_speed(t.id);
  if v.stop_lat is not null then dist := app.dist_m(t.last_lat, t.last_lng, v.stop_lat, v.stop_lng); end if;
  return jsonb_build_object('live', true, 'leg', t.leg, 'lat', t.last_lat, 'lng', t.last_lng, 'seen_at', t.last_seen_at,
    'trail', app.trip_trail(t.id), 'stop', v.stop, 'stop_lat', v.stop_lat, 'stop_lng', v.stop_lng,
    'dist_m', round(dist), 'eta_min', case when dist is not null then app.eta_min(dist, sp) end);
end $$;

-- ---------- principal: every van on the road today, on one map ----------
create or replace function public.transport_live()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Karachi')::date; out jsonb;
begin
  if not coalesce(app.is_admin(), false) then raise exception 'Only the office can see all vans.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'van_id', v.id, 'name', v.name, 'plate', v.plate, 'leg', t.leg, 'lat', t.last_lat, 'lng', t.last_lng, 'seen_at', t.last_seen_at,
    'driver', coalesce(p.full_name, v.driver_name), 'phone', coalesce(p.phone, v.driver_phone),
    'on_board', (select count(*) from (select distinct on (e.student_id) e.kind from trip_events e where e.trip_id = t.id order by e.student_id, e.at desc) x where x.kind = 'boarded'),
    'sos', exists (select 1 from transport_sos s where s.van_id = v.id and s.status = 'open'),
    'trail', app.trip_trail(t.id),
    'stops', (select coalesce(jsonb_agg(jsonb_build_object('name', st.name, 'lat', st.lat, 'lng', st.lng) order by st.sort), '[]')
              from transport_stops st where st.route_id = v.route_id and st.lat is not null)
  ) order by v.name), '[]') into out
  from van_trips t join vans v on v.id = t.van_id left join profiles p on p.id = v.driver_profile_id
  where t.campus_id = app.my_campus() and t.date = d and t.status = 'open' and t.last_lat is not null;
  return out;
end $$;

-- ---------- driver's phone: which children's families should hear "the van is close" ----------
-- Morning: children not picked yet whose stop is within p_radius. Afternoon: children on board
-- whose stop is within p_radius. Each child is returned once per trip.
create or replace function public.trip_near(p_van uuid, p_date date, p_leg text, p_radius int default 1000)
returns table (student_id uuid, name text, minutes int)
language plpgsql security definer set search_path = public as $$
declare t record; sp real;
begin
  if not app.is_my_van(p_van) then raise exception 'This is not your vehicle.'; end if;
  select * into t from van_trips where van_id = p_van and date = p_date and leg = p_leg;
  if t.id is null or t.status <> 'open' or t.last_lat is null or t.last_seen_at < now() - interval '2 minutes' then return; end if;
  sp := app.trip_speed(t.id);
  return query
  with kids as (
    select s.id, s.full_name, app.dist_m(t.last_lat, t.last_lng, st.lat, st.lng) as dist,
      (select e.kind from trip_events e where e.trip_id = t.id and e.student_id = s.id order by e.at desc limit 1) as last_kind
    from van_students vs join students s on s.id = vs.student_id and s.status = 'enrolled'
    join transport_stops st on st.id = vs.stop_id and st.lat is not null and st.lng is not null
    where vs.van_id = p_van and (vs.legs = 'both' or vs.legs = case when p_leg = 'morning' then 'pick' else 'drop' end)
  ), due as (
    select k.* from kids k
    where k.dist <= least(greatest(p_radius, 200), 3000)
      and case when p_leg = 'morning' then coalesce(k.last_kind, 'undo') = 'undo' else k.last_kind = 'boarded' end
      and not exists (select 1 from trip_near_alerts a where a.trip_id = t.id and a.student_id = k.id)
  ), ins as (
    insert into trip_near_alerts (trip_id, student_id) select t.id, due.id from due on conflict do nothing returning trip_near_alerts.student_id
  )
  select due.id, due.full_name, app.eta_min(due.dist, sp) from due join ins on ins.student_id = due.id;
end $$;

do $$ declare f text; begin
  foreach f in array array['my_child_bus_live(uuid)', 'transport_live()', 'trip_near(uuid, date, text, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function app.trip_speed(uuid), app.trip_trail(uuid) from public, anon;
grant execute on function app.trip_speed(uuid), app.trip_trail(uuid) to authenticated;
