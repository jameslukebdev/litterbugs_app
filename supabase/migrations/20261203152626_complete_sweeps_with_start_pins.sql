-- A finished sweep earns the existing three cleaner points as part of submission.
-- Keep the legacy 'approved' status so installed clients immediately show the award.
create function private.credit_completed_street_sweep(sweep public.street_sweeps)
returns void language plpgsql set search_path = '' as $$
begin
  perform private.award_rank_point_event(sweep.user_id, 'sweep_completed', sweep.id, sweep.ended_at);
  insert into private.community_cells (cell, latitude, longitude)
  values (round(sweep.latitude::numeric, 2) || ',' || round(sweep.longitude::numeric, 2),
          round(sweep.latitude::numeric, 2), round(sweep.longitude::numeric, 2))
  on conflict (cell) do nothing;
end;
$$;
revoke all on function private.credit_completed_street_sweep(public.street_sweeps)
  from public, anon, authenticated, service_role;

create or replace function public.submit_street_sweep(p_sweep_id uuid, p_photo_paths text[], p_nodes jsonb default '[]'::jsonb)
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
  -- A retry after the client lost a successful response is already complete.
  if sweep.status = 'approved' and sweep.photo_paths = p_photo_paths then
    return;
  end if;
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
    set photo_paths = p_photo_paths, nodes = clean_nodes, status = 'approved', submitted_at = now(), updated_at = now()
    where id = p_sweep_id;
  perform private.credit_completed_street_sweep(sweep);
end;
$function$;

-- Finish any sweeps waiting for the former human review. Leave prior decisions intact.
do $$
declare
  sweep public.street_sweeps;
begin
  for sweep in
    update public.street_sweeps set status = 'approved', updated_at = now()
    where status = 'submitted' returning *
  loop
    perform private.credit_completed_street_sweep(sweep);
  end loop;
end;
$$;

-- All released general maps use this feed. Its coordinates are the first route fix
-- or the original pin. The detail RPC still supplies the route and its nodes.
create or replace function public.recent_street_sweeps(p_days integer default 30, p_limit integer default 300)
returns table (id uuid, name text, street text, latitude double precision, longitude double precision,
               started_at timestamptz, ended_at timestamptz, bags integer, photo_path text, distance_m integer, route jsonb,
               nodes jsonb)
language sql
stable
security definer
set search_path to ''
as $function$
  select s.id, private.leaderboard_name(p.display_name, p.username), s.street,
         coalesce((s.route->0->>0)::double precision, s.latitude),
         coalesce((s.route->0->>1)::double precision, s.longitude),
         s.started_at, s.ended_at, s.bags::integer, s.photo_paths[cardinality(s.photo_paths)],
         s.distance_m, null::jsonb, '[]'::jsonb
  from public.street_sweeps s
  join public.profiles p on p.id = s.user_id
  where s.status in ('submitted', 'approved')
    and s.started_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
  order by s.started_at desc
  limit greatest(1, least(coalesce(p_limit, 300), 1000));
$function$;
