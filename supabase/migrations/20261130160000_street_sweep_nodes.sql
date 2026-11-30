-- Street sweeps, Nov 30 owner decisions:
-- 1. Show the whole route to everyone, start and end included. Many sweeps are shorter than the 400 m the
--    old trim needed, so most routes would have shown nothing.
-- 2. Route nodes: where each bag was filled, each photo was taken and each report was cleaned along the way,
--    so the finished sweep's map shows them on the route. Reports cleaned along the way still go through the
--    normal cleanup flow and pay; the node only links the cleanup to the sweep.

update public.street_sweeps set public_route = route where route is not null;

alter table public.street_sweeps
  add column nodes jsonb not null default '[]'::jsonb
  check (jsonb_typeof(nodes) = 'array' and jsonb_array_length(nodes) <= 300);

-- Same as before, without trimming the shared route.
create or replace function public.create_recorded_street_sweep(
  p_street text, p_place_label text, p_route jsonb, p_started_at timestamptz, p_ended_at timestamptz, p_bags integer,
  p_drawn boolean default false
) returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  me uuid := auth.uid();
  sweep uuid;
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

  middle := p_route -> (n / 2);
  sweep := public.create_street_sweep(p_street, p_place_label, (middle->>0)::float8, (middle->>1)::float8, p_started_at, p_ended_at, p_bags);
  update public.street_sweeps
    set source = case when coalesce(p_drawn, false) then 'manual' else 'app' end,
        route = p_route, public_route = p_route,
        distance_m = round(private.route_metres(p_route))::integer
    where id = sweep;
  return sweep;
end;
$function$;

-- Submit now also takes the route nodes (optional, so the 2.3.0 build that only sends photos keeps working).
-- Each node: {"kind": "photo" | "bag" | "report", "at": timestamp, "lat": n, "lng": n, "photo": index, "report_id": uuid}.
drop function public.submit_street_sweep(uuid, text[]);
create function public.submit_street_sweep(p_sweep_id uuid, p_photo_paths text[], p_nodes jsonb default '[]'::jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  me uuid := auth.uid();
  sweep public.street_sweeps;
  path text;
  node jsonb;
  kind text;
  clean_nodes jsonb := '[]'::jsonb;
  photo_count integer := coalesce(cardinality(p_photo_paths), 0);
  at_time timestamptz;
begin
  select * into sweep from public.street_sweeps where id = p_sweep_id and user_id = me for update;
  if not found or sweep.status <> 'draft' then
    raise exception 'This sweep can no longer be changed.' using errcode = '42501';
  end if;
  if photo_count not between 2 and 8 then
    raise exception 'Add a start and a finish photo.' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_photo_paths) x) <> photo_count then
    raise exception 'Each photo can only be added once.' using errcode = '22023';
  end if;
  foreach path in array p_photo_paths loop
    if split_part(path, '/', 1) <> me::text or split_part(path, '/', 2) <> p_sweep_id::text
      or not exists (select 1 from storage.objects o where o.bucket_id = 'sweep_photos' and o.name = path) then
      raise exception 'A photo is missing. Please add it again.' using errcode = '22023';
    end if;
  end loop;

  -- Keep only well-formed nodes from this sweep's own time, rebuilt with known keys only.
  if jsonb_typeof(p_nodes) = 'array' then
    for node in select value from jsonb_array_elements(p_nodes) limit 300 loop
      continue when jsonb_typeof(node) <> 'object';
      kind := node->>'kind';
      continue when kind is null or kind not in ('photo', 'bag', 'report');
      continue when jsonb_typeof(node->'lat') <> 'number' or jsonb_typeof(node->'lng') <> 'number'
        or abs((node->>'lat')::float8) > 90 or abs((node->>'lng')::float8) > 180;
      begin
        at_time := (node->>'at')::timestamptz;
      exception when others then
        continue;
      end;
      continue when at_time is null or at_time < sweep.started_at - interval '15 minutes' or at_time > sweep.ended_at + interval '15 minutes';
      if kind = 'photo' then
        continue when jsonb_typeof(node->'photo') <> 'number' or (node->>'photo')::numeric <> floor((node->>'photo')::numeric)
          or (node->>'photo')::integer not between 0 and photo_count - 1;
        clean_nodes := clean_nodes || jsonb_build_array(jsonb_build_object('kind', kind, 'at', at_time, 'lat', (node->>'lat')::float8,
          'lng', (node->>'lng')::float8, 'photo', (node->>'photo')::integer));
      elsif kind = 'report' then
        continue when (node->>'report_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or not exists (select 1 from public.reports r where r.id = (node->>'report_id')::uuid);
        clean_nodes := clean_nodes || jsonb_build_array(jsonb_build_object('kind', kind, 'at', at_time, 'lat', (node->>'lat')::float8,
          'lng', (node->>'lng')::float8, 'report_id', (node->>'report_id')::uuid));
      else
        clean_nodes := clean_nodes || jsonb_build_array(jsonb_build_object('kind', kind, 'at', at_time, 'lat', (node->>'lat')::float8,
          'lng', (node->>'lng')::float8));
      end if;
    end loop;
  end if;

  update public.street_sweeps
    set photo_paths = p_photo_paths, nodes = clean_nodes, status = 'submitted', submitted_at = now(), updated_at = now()
    where id = p_sweep_id;
end;
$function$;
revoke all on function public.submit_street_sweep(uuid, text[], jsonb) from public, anon;
grant execute on function public.submit_street_sweep(uuid, text[], jsonb) to authenticated;

-- One sweep: the whole route for everyone, plus its nodes and the reports cleaned along the way.
drop function public.street_sweep_details(uuid);
create function public.street_sweep_details(p_sweep_id uuid)
returns table (
  id uuid, profile_id uuid, name text, street text, place_label text, latitude double precision, longitude double precision,
  started_at timestamptz, ended_at timestamptz, bags integer, distance_m integer, route jsonb, photo_paths text[], status text,
  cheers integer, cheered boolean, is_owner boolean, nodes jsonb, reports_cleaned jsonb
)
language sql
stable
security definer
set search_path to ''
as $function$
  select s.id, s.user_id, private.leaderboard_name(p.display_name, p.username), s.street, s.place_label,
         s.latitude, s.longitude, s.started_at, s.ended_at, s.bags::integer, s.distance_m,
         s.route,
         s.photo_paths, s.status,
         (select count(*)::integer from public.street_sweep_cheers c where c.sweep_id = s.id),
         exists (select 1 from public.street_sweep_cheers c where c.sweep_id = s.id and c.user_id = (select auth.uid())),
         s.user_id = (select auth.uid()),
         s.nodes,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'cleanup_state', r.cleanup_state) order by n.ord)
           from jsonb_array_elements(s.nodes) with ordinality as n(node, ord)
           join public.reports r on r.id = (n.node->>'report_id')::uuid
           where n.node->>'kind' = 'report' and r.is_published and r.cancelled_at is null
         ), '[]'::jsonb)
  from public.street_sweeps s
  join public.profiles p on p.id = s.user_id
  where s.id = p_sweep_id
    and (s.status in ('submitted', 'approved') or s.user_id = (select auth.uid()) or (select public.is_cleanup_admin()));
$function$;
revoke all on function public.street_sweep_details(uuid) from public;
grant execute on function public.street_sweep_details(uuid) to anon, authenticated;

-- The map's recent sweeps: the whole route and its nodes.
drop function public.recent_street_sweeps(integer, integer);
create function public.recent_street_sweeps(p_days integer default 30, p_limit integer default 300)
returns table (id uuid, name text, street text, latitude double precision, longitude double precision,
               started_at timestamptz, ended_at timestamptz, bags integer, photo_path text, distance_m integer, route jsonb,
               nodes jsonb)
language sql
stable
security definer
set search_path to ''
as $function$
  select s.id, private.leaderboard_name(p.display_name, p.username), s.street, s.latitude, s.longitude,
         s.started_at, s.ended_at, s.bags::integer, s.photo_paths[cardinality(s.photo_paths)],
         s.distance_m, s.route, s.nodes
  from public.street_sweeps s
  join public.profiles p on p.id = s.user_id
  where s.status in ('submitted', 'approved')
    and s.started_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
  order by s.started_at desc
  limit greatest(1, least(coalesce(p_limit, 300), 1000));
$function$;
revoke all on function public.recent_street_sweeps(integer, integer) from public;
grant execute on function public.recent_street_sweeps(integer, integer) to anon, authenticated;
