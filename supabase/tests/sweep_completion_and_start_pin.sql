begin;
do $test$
declare
  member uuid := gen_random_uuid();
  sweep_id uuid;
  photos text[];
  route jsonb := '[[36.1,-81.1],[36.2,-81.2],[36.3,-81.3]]';
  nodes jsonb;
  pin record;
  detail record;
  mode integer;
  started timestamptz;
begin
  insert into auth.users(id,email,is_anonymous,raw_user_meta_data,created_at)
  values (member, member || '@example.test', false, '{}', now());
  insert into public.profiles(id,display_name) values (member,'Sweep test') on conflict (id) do nothing;
  perform set_config('request.jwt.claim.sub', member::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',member,'role','authenticated','is_anonymous',false)::text, true);

  -- Recorded route, hand-drawn route and historical pin-only submission paths.
  for mode in 1..3 loop
    started := now() - mode * interval '1 hour';
    if mode = 3 then
      sweep_id := public.create_street_sweep('Test street', null, 36.1, -81.1, started, started + interval '20 minutes', 1);
    else
      sweep_id := public.create_recorded_street_sweep('Test street', null, route, started, started + interval '20 minutes', 1, mode = 2);
    end if;
    photos := array[member || '/' || sweep_id || '/start.jpg', member || '/' || sweep_id || '/end.jpg'];
    insert into storage.objects(bucket_id,name) select 'sweep_photos', unnest(photos);
    nodes := jsonb_build_array(jsonb_build_object('kind','bag','at',started,'lat',36.2,'lng',-81.2));
    if mode = 1 then
      perform public.submit_street_sweep(sweep_id, photos, nodes);
    else
      perform public.submit_street_sweep(sweep_id, photos);
    end if;
    perform public.submit_street_sweep(sweep_id, photos);
    assert (select status = 'approved' and reviewed_by is null from public.street_sweeps where id = sweep_id);
    assert (select count(*) = 1 and sum(points) = 3 from public.rank_point_events where source_type = 'sweep_completed' and source_id = sweep_id);
    select * into strict pin from public.recent_street_sweeps() where id = sweep_id;
    assert pin.latitude = 36.1 and pin.longitude = -81.1 and pin.route is null and pin.nodes = '[]'::jsonb;
    select * into strict detail from public.street_sweep_details(sweep_id);
    if mode < 3 then
      assert detail.route = route;
    end if;
    if mode = 1 then
      assert jsonb_array_length(detail.nodes) = 1;
    end if;
  end loop;
end;
$test$;
rollback;
