-- Street sweeps recorded in the app: a GPS route ([[lat, lng], ...]) and its distance.
-- The full route is only ever shown to its owner (and admins). Everyone else gets public_route:
-- the same line with the first and last 200 m removed, so a sweep never shows where someone lives.
-- The map pin sits at the middle of the public route, not at the start.

alter table public.street_sweeps add column public_route jsonb check (public_route is null or jsonb_typeof(public_route) = 'array');

-- Metres between two points (haversine).
create or replace function private.metres_between(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select 2 * 6371000 * asin(sqrt(least(1::double precision,
    power(sin(radians((b_lat - a_lat) / 2)), 2)
    + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians((b_lng - a_lng) / 2)), 2))));
$$;

create or replace function private.route_metres(route jsonb)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select coalesce(sum(private.metres_between((p.value->>0)::float8, (p.value->>1)::float8, (q.value->>0)::float8, (q.value->>1)::float8)), 0)
  from jsonb_array_elements(route) with ordinality p(value, i)
  join jsonb_array_elements(route) with ordinality q(value, j) on q.j = p.i + 1;
$$;

-- The part of a route more than `hide` metres from both ends (null when nothing is left).
create or replace function private.trim_route(route jsonb, hide double precision)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  total double precision := private.route_metres(route);
  walked double precision := 0;
  previous jsonb;
  point jsonb;
  kept jsonb := '[]'::jsonb;
begin
  if route is null or jsonb_array_length(route) < 2 or total <= 2 * hide then return null; end if;
  for point in select value from jsonb_array_elements(route) loop
    if previous is not null then
      walked := walked + private.metres_between((previous->>0)::float8, (previous->>1)::float8, (point->>0)::float8, (point->>1)::float8);
    end if;
    if walked >= hide and walked <= total - hide then kept := kept || jsonb_build_array(point); end if;
    previous := point;
  end loop;
  return case when jsonb_array_length(kept) >= 2 then kept end;
end;
$$;

-- Step 1 for an app sweep: the recorded route, times and bags. Photos and submit_street_sweep follow.
create or replace function public.create_recorded_street_sweep(
  p_street text,
  p_place_label text,
  p_route jsonb,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_bags integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sweep uuid;
  public_line jsonb;
  middle jsonb;
  n integer;
begin
  if not (select public.is_permanent_user()) then
    raise exception 'Sign in to log a sweep.' using errcode = '42501';
  end if;
  n := case when jsonb_typeof(p_route) = 'array' then jsonb_array_length(p_route) else 0 end;
  if n < 2 or n > 6000 then
    raise exception 'This route couldn''t be saved.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_route) p
    where jsonb_typeof(p.value) <> 'array' or jsonb_array_length(p.value) <> 2
      or jsonb_typeof(p.value->0) <> 'number' or jsonb_typeof(p.value->1) <> 'number'
      or abs((p.value->>0)::float8) > 90 or abs((p.value->>1)::float8) > 180
  ) then
    raise exception 'This route couldn''t be saved.' using errcode = '22023';
  end if;
  if private.route_metres(p_route) > 200000 then
    raise exception 'This route couldn''t be saved.' using errcode = '22023';
  end if;

  public_line := private.trim_route(p_route, 200);
  middle := coalesce(public_line, p_route) -> (jsonb_array_length(coalesce(public_line, p_route)) / 2);

  sweep := public.create_street_sweep(p_street, p_place_label, (middle->>0)::float8, (middle->>1)::float8, p_started_at, p_ended_at, p_bags);
  update public.street_sweeps
    set source = 'app', route = p_route, public_route = public_line,
        distance_m = round(private.route_metres(p_route))::integer
    where id = sweep;
  return sweep;
end;
$$;
revoke all on function public.create_recorded_street_sweep(text, text, jsonb, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.create_recorded_street_sweep(text, text, jsonb, timestamptz, timestamptz, integer) to authenticated;

-- Owners and admins see the full route; everyone else the trimmed one.
create or replace function public.street_sweep_details(p_sweep_id uuid)
returns table (
  id uuid,
  profile_id uuid,
  name text,
  street text,
  place_label text,
  latitude double precision,
  longitude double precision,
  started_at timestamptz,
  ended_at timestamptz,
  bags integer,
  distance_m integer,
  route jsonb,
  photo_paths text[],
  status text,
  cheers integer,
  cheered boolean,
  is_owner boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.user_id, private.leaderboard_name(p.display_name, p.username), s.street, s.place_label,
         s.latitude, s.longitude, s.started_at, s.ended_at, s.bags::integer, s.distance_m,
         case when s.user_id = (select auth.uid()) or (select public.is_cleanup_admin()) then s.route else s.public_route end,
         s.photo_paths, s.status,
         (select count(*)::integer from public.street_sweep_cheers c where c.sweep_id = s.id),
         exists (select 1 from public.street_sweep_cheers c where c.sweep_id = s.id and c.user_id = (select auth.uid())),
         s.user_id = (select auth.uid())
  from public.street_sweeps s
  join public.profiles p on p.id = s.user_id
  where s.id = p_sweep_id
    and (s.status in ('submitted', 'approved') or s.user_id = (select auth.uid()) or (select public.is_cleanup_admin()));
$$;

drop function public.recent_street_sweeps(integer, integer);
create function public.recent_street_sweeps(p_days integer default 30, p_limit integer default 300)
returns table (id uuid, name text, street text, latitude double precision, longitude double precision,
               started_at timestamptz, ended_at timestamptz, bags integer, photo_path text,
               distance_m integer, route jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, private.leaderboard_name(p.display_name, p.username), s.street, s.latitude, s.longitude,
         s.started_at, s.ended_at, s.bags::integer, s.photo_paths[cardinality(s.photo_paths)],
         s.distance_m, s.public_route
  from public.street_sweeps s
  join public.profiles p on p.id = s.user_id
  where s.status in ('submitted', 'approved')
    and s.started_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
  order by s.started_at desc
  limit greatest(1, least(coalesce(p_limit, 300), 1000));
$$;
revoke all on function public.recent_street_sweeps(integer, integer) from public;
grant execute on function public.recent_street_sweeps(integer, integer) to anon, authenticated;

-- A member's own sweeps include distance for the profile list.
drop function public.member_street_sweeps(uuid, integer);
create function public.member_street_sweeps(p_profile_id uuid, p_limit integer default 24)
returns table (id uuid, street text, place_label text, started_at timestamptz, ended_at timestamptz, bags integer,
               photo_path text, cheers integer, distance_m integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.street, s.place_label, s.started_at, s.ended_at, s.bags::integer,
         s.photo_paths[cardinality(s.photo_paths)],
         (select count(*)::integer from public.street_sweep_cheers c where c.sweep_id = s.id),
         s.distance_m
  from public.street_sweeps s
  where s.user_id = p_profile_id and s.status in ('submitted', 'approved')
  order by s.started_at desc
  limit greatest(1, least(coalesce(p_limit, 24), 100));
$$;
revoke all on function public.member_street_sweeps(uuid, integer) from public;
grant execute on function public.member_street_sweeps(uuid, integer) to anon, authenticated;
