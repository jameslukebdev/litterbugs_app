-- Admin review shows how each sweep's route was made: a GPS recording (app), drawn by hand on the
-- website map, or a pin only, with its distance.
drop function public.admin_street_sweeps_to_review(integer);
create function public.admin_street_sweeps_to_review(p_limit integer default 50)
returns table (id uuid, profile_id uuid, name text, street text, place_label text, latitude double precision,
               longitude double precision, started_at timestamptz, ended_at timestamptz, bags integer,
               photo_paths text[], submitted_at timestamptz, route_kind text, distance_m integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.is_cleanup_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  return query
    select s.id, s.user_id, coalesce(nullif(btrim(p.display_name), ''), p.username, 'A Litterbug'), s.street, s.place_label,
           s.latitude, s.longitude, s.started_at, s.ended_at, s.bags::integer, s.photo_paths, s.submitted_at,
           case when s.route is null then 'pin' when s.source = 'app' then 'gps' else 'drawn' end,
           s.distance_m
    from public.street_sweeps s
    join public.profiles p on p.id = s.user_id
    where s.status = 'submitted'
    order by s.submitted_at
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;
revoke all on function public.admin_street_sweeps_to_review(integer) from public, anon;
grant execute on function public.admin_street_sweeps_to_review(integer) to authenticated;
