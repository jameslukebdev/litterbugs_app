-- Website sweeps can include a route drawn by tapping along the streets on the map. It is saved
-- exactly like an app route (same checks, same 200 m privacy trim) but marked source = 'manual',
-- so reviewers can tell a hand-drawn route from a GPS recording. The app keeps calling without
-- p_drawn and still gets source = 'app'.

drop function public.create_recorded_street_sweep(text, text, jsonb, timestamptz, timestamptz, integer);

create function public.create_recorded_street_sweep(
  p_street text,
  p_place_label text,
  p_route jsonb,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_bags integer,
  p_drawn boolean default false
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
    set source = case when coalesce(p_drawn, false) then 'manual' else 'app' end,
        route = p_route, public_route = public_line,
        distance_m = round(private.route_metres(p_route))::integer
    where id = sweep;
  return sweep;
end;
$$;
revoke all on function public.create_recorded_street_sweep(text, text, jsonb, timestamptz, timestamptz, integer, boolean) from public, anon;
grant execute on function public.create_recorded_street_sweep(text, text, jsonb, timestamptz, timestamptz, integer, boolean) to authenticated;
