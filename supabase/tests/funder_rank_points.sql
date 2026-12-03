begin;

-- Roll back every fixture. Also exercises historical payments: no award hook
-- or checkout replay is required for an existing successful contribution.
do $$
declare
  donor uuid := gen_random_uuid();
  other_donor uuid := gen_random_uuid();
  first_report uuid := gen_random_uuid();
  second_report uuid := gen_random_uuid();
  town uuid := gen_random_uuid();
  gift uuid;
  board_row record;
begin
  insert into auth.users(id,email,is_anonymous,raw_user_meta_data,created_at)
  values (donor, donor || '@example.test', false, '{}', now()),
         (other_donor, other_donor || '@example.test', false, '{}', now());
  insert into public.profiles(id,display_name) values (donor,'Funder'), (other_donor,'Other Funder')
  on conflict (id) do nothing;
  insert into public.reports(id,user_id,title,latitude,longitude,photo_paths,expires_at)
  select id, other_donor, 'Rank test report', 35, -78, array[other_donor || '/photo.jpg'], now() + interval '30 days'
  from unnest(array[first_report,second_report]) as reports(id);
  insert into public.communities(id,slug,path,name,kind,area_key,area_name,country_code,country_name)
  values (town, town::text, '/test/' || town, 'Fixture Town', 'city', town::text, 'Fixture', 'US', 'United States');
  insert into private.report_communities(report_id,community_id,cell)
  values (first_report,town,'35,-78'), (second_report,town,'35,-78')
  on conflict (report_id) do update set community_id=excluded.community_id;

  insert into public.cleanup_contributions(report_id,contributor_id,client_request_id,
    principal_amount_cents,platform_fee_cents,total_amount_cents,pricing_version,show_contributor_name)
  values (first_report,donor,gen_random_uuid(),500,100,600,2,true) returning id into gift;
  assert public.get_rank_points(donor) = 0, 'pending has no points';
  update public.cleanup_contributions set status='failed' where id=gift;
  assert public.get_rank_points(donor) = 0, 'failed has no points';
  update public.cleanup_contributions set status='succeeded',succeeded_at=now(),
    auto_refund_due_at=now()+interval '23 months' where id=gift;
  assert public.get_rank_points(donor) = 1, 'first successful funding earns one point';
  insert into public.cleanup_contributions(report_id,contributor_id,client_request_id,
    principal_amount_cents,platform_fee_cents,total_amount_cents,pricing_version,
    status,succeeded_at,auto_refund_due_at,show_contributor_name)
  select report_id, member, gen_random_uuid(), 1000, 200, 1200, 2, 'paid_out',
    now(), now()+interval '23 months', shown
  from (values (first_report,donor,true), (second_report,donor,false), (first_report,other_donor,false))
    v(report_id,member,shown);
  assert public.get_rank_points(donor) = 2, 'distinct cleanups including private funding';
  assert public.get_rank_points(other_donor) = 1, 'second funder of the same cleanup';
  select * into strict board_row from public.community_leaderboard(town::text,'fund','all',5);
  assert board_row.profile_id=donor and board_row.score=1 and board_row.rank_points=2,
    'private funding counts toward rank without identifying its funder on the board';

  perform set_config('request.jwt.claim.sub', donor::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub',donor,'role','authenticated')::text, true);
  assert (select count(*)=2 and sum(points)=2 and bool_and(kind='fund') from public.my_rank_point_events()),
    'point history belongs to this donor and labels both funded cleanups';
  assert not has_table_privilege('anon','private.member_rank_events','SELECT');
  assert not has_table_privilege('authenticated','private.member_rank_events','SELECT');

  update public.cleanup_contributions set status='refunded',refunded_at=now() where id=gift;
  assert public.get_rank_points(donor)=2, 'another qualifying payment preserves the point';
  update public.cleanup_contributions set status='refund_pending',refund_requested_at=now()
    where report_id=first_report and contributor_id=donor and status='paid_out';
  assert public.get_rank_points(donor)=1, 'no qualifying payment remains for the first report';
  assert public.get_rank_points(other_donor)=1, 'one member refund leaves the other member point intact';
  insert into public.rank_point_events(user_id,source_id,source_type,points,created_at)
  values (other_donor,first_report,'report_created',1,now());
  assert public.get_rank_points(other_donor)=2, 'funding and reporting points add together';
end;
$$;

rollback;
