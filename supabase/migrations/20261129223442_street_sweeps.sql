-- Street sweeps: someone walks a street picking up litter.
--
-- Website v1 logs a sweep by hand (place, time, bags, 2-8 photos: the first is the start, the last
-- the finish). The app will later add a recorded GPS route (route, distance_m, source = 'app').
-- A logged sweep is public straight away (its photos already passed the media safety checks);
-- cleaner-board points (3, like a cleanup) land only when an admin approves the photos.
--
-- Additive: no existing table changes behaviour. Existing functions are extended with a new
-- 'sweep_completed' rank source, which nothing awards until an admin approves a sweep.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.street_sweeps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected')),
  source text not null default 'manual' check (source in ('manual', 'app')),
  street text not null check (char_length(btrim(street)) between 2 and 80),
  place_label text check (char_length(place_label) <= 120),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  bags smallint not null check (bags between 0 and 50),
  route jsonb check (route is null or jsonb_typeof(route) = 'array'),
  distance_m integer check (distance_m between 0 and 200000),
  photo_paths text[] not null default '{}',
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text check (char_length(review_note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint street_sweeps_duration_check check (
    ended_at >= started_at + interval '10 minutes' and ended_at <= started_at + interval '12 hours'
  ),
  constraint street_sweeps_photos_check check (status = 'draft' or cardinality(photo_paths) between 2 and 8)
);

create index street_sweeps_user_idx on public.street_sweeps (user_id, started_at desc);
create index street_sweeps_visible_idx on public.street_sweeps (started_at desc) where status in ('submitted', 'approved');
create index street_sweeps_review_idx on public.street_sweeps (submitted_at) where status = 'submitted';
create index street_sweeps_reviewed_by_idx on public.street_sweeps (reviewed_by);

comment on table public.street_sweeps is
  'Street sweeps. Public reads go through street_sweep_details/member_street_sweeps/recent_street_sweeps.';

create table public.street_sweep_cheers (
  sweep_id uuid not null references public.street_sweeps(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (sweep_id, user_id)
);
create index street_sweep_cheers_user_idx on public.street_sweep_cheers (user_id);

alter table public.street_sweeps enable row level security;
alter table public.street_sweep_cheers enable row level security;
revoke all on public.street_sweeps from anon, authenticated;
revoke all on public.street_sweep_cheers from anon, authenticated;

-- Owners read their own sweeps (drafts included). Everything else goes through the functions below.
grant select on public.street_sweeps to authenticated;
create policy "Owners read their own sweeps" on public.street_sweeps
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Photos: a private bucket, filled only by the media safety pipeline (service role).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sweep_photos', 'sweep_photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy "Visible sweep photos are readable" on storage.objects
  for select to public
  using (
    bucket_id = 'sweep_photos'
    and exists (
      select 1 from public.street_sweeps s
      where objects.name = any (s.photo_paths)
        and (s.status in ('submitted', 'approved') or s.user_id = (select auth.uid()) or (select public.is_cleanup_admin()))
    )
  );

create policy "Owners can delete sweep photos" on storage.objects
  for delete to authenticated
  using (
    (select public.is_permanent_user())
    and bucket_id = 'sweep_photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "sweep_quarantine_upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media_quarantine'
    and (select public.is_permanent_user())
    and cardinality(storage.foldername(name)) = 2
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (storage.foldername(name))[2] = 'sweep'
    and storage.filename(name) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpe?g|png|webp|heic|heif)$'
  );

alter table public.media_scan_attempts drop constraint media_scan_attempts_media_kind_check;
alter table public.media_scan_attempts add constraint media_scan_attempts_media_kind_check
  check (media_kind = any (array['report', 'cleanup', 'avatar', 'issue', 'sweep']));

-- ---------------------------------------------------------------------------
-- Logging a sweep
-- ---------------------------------------------------------------------------

-- Step 1: a draft, so photos have somewhere to go.
create or replace function public.create_street_sweep(
  p_street text,
  p_place_label text,
  p_latitude double precision,
  p_longitude double precision,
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
begin
  if not (select public.is_permanent_user()) then
    raise exception 'Sign in to log a sweep.' using errcode = '42501';
  end if;
  if p_started_at < now() - interval '14 days' then
    raise exception 'Log sweeps from the last two weeks.' using errcode = '22023';
  end if;
  if p_ended_at > now() + interval '5 minutes' then
    raise exception 'The finish time is in the future.' using errcode = '22023';
  end if;
  if p_ended_at < p_started_at + interval '10 minutes' then
    raise exception 'A sweep is at least 10 minutes.' using errcode = '22023';
  end if;
  if p_ended_at > p_started_at + interval '12 hours' then
    raise exception 'A sweep is at most 12 hours.' using errcode = '22023';
  end if;
  if (select count(*) from public.street_sweeps where user_id = me and created_at > now() - interval '24 hours') >= 6 then
    raise exception 'Too many sweeps today. Try again tomorrow.' using errcode = '54000';
  end if;
  if exists (
    select 1 from public.street_sweeps
    where user_id = me and status in ('submitted', 'approved')
      and tstzrange(started_at, ended_at) && tstzrange(p_started_at, p_ended_at)
  ) then
    raise exception 'You already logged a sweep at that time.' using errcode = '23P01';
  end if;

  -- Abandoned drafts (photos that never finished) are replaced, not kept.
  delete from public.street_sweeps where user_id = me and status = 'draft' and created_at < now() - interval '1 hour';

  insert into public.street_sweeps (user_id, street, place_label, latitude, longitude, started_at, ended_at, bags)
  values (me, btrim(p_street), nullif(btrim(coalesce(p_place_label, '')), ''), p_latitude, p_longitude, p_started_at, p_ended_at, p_bags)
  returning id into sweep;
  return sweep;
end;
$$;
revoke all on function public.create_street_sweep(text, text, double precision, double precision, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.create_street_sweep(text, text, double precision, double precision, timestamptz, timestamptz, integer) to authenticated;

-- Step 2: attach the checked photos (in order: start first, finish last) and publish.
create or replace function public.submit_street_sweep(p_sweep_id uuid, p_photo_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sweep public.street_sweeps;
  path text;
begin
  select * into sweep from public.street_sweeps where id = p_sweep_id and user_id = me for update;
  if not found or sweep.status <> 'draft' then
    raise exception 'This sweep can no longer be changed.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_photo_paths), 0) not between 2 and 8 then
    raise exception 'Add a start and a finish photo.' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_photo_paths) x) <> cardinality(p_photo_paths) then
    raise exception 'Each photo can only be added once.' using errcode = '22023';
  end if;
  foreach path in array p_photo_paths loop
    if split_part(path, '/', 1) <> me::text or split_part(path, '/', 2) <> p_sweep_id::text
      or not exists (select 1 from storage.objects o where o.bucket_id = 'sweep_photos' and o.name = path) then
      raise exception 'A photo is missing. Please add it again.' using errcode = '22023';
    end if;
  end loop;

  update public.street_sweeps
    set photo_paths = p_photo_paths, status = 'submitted', submitted_at = now(), updated_at = now()
    where id = p_sweep_id;
end;
$$;
revoke all on function public.submit_street_sweep(uuid, text[]) from public, anon;
grant execute on function public.submit_street_sweep(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Reading sweeps
-- ---------------------------------------------------------------------------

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
         s.latitude, s.longitude, s.started_at, s.ended_at, s.bags::integer, s.distance_m, s.route, s.photo_paths,
         s.status,
         (select count(*)::integer from public.street_sweep_cheers c where c.sweep_id = s.id),
         exists (select 1 from public.street_sweep_cheers c where c.sweep_id = s.id and c.user_id = (select auth.uid())),
         s.user_id = (select auth.uid())
  from public.street_sweeps s
  join public.profiles p on p.id = s.user_id
  where s.id = p_sweep_id
    and (s.status in ('submitted', 'approved') or s.user_id = (select auth.uid()) or (select public.is_cleanup_admin()));
$$;
revoke all on function public.street_sweep_details(uuid) from public;
grant execute on function public.street_sweep_details(uuid) to anon, authenticated;

create or replace function public.member_street_sweeps(p_profile_id uuid, p_limit integer default 24)
returns table (id uuid, street text, place_label text, started_at timestamptz, ended_at timestamptz, bags integer, photo_path text, cheers integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.street, s.place_label, s.started_at, s.ended_at, s.bags::integer,
         s.photo_paths[cardinality(s.photo_paths)],
         (select count(*)::integer from public.street_sweep_cheers c where c.sweep_id = s.id)
  from public.street_sweeps s
  where s.user_id = p_profile_id and s.status in ('submitted', 'approved')
  order by s.started_at desc
  limit greatest(1, least(coalesce(p_limit, 24), 100));
$$;
revoke all on function public.member_street_sweeps(uuid, integer) from public;
grant execute on function public.member_street_sweeps(uuid, integer) to anon, authenticated;

-- Recent sweeps for the map (last 30 days by default).
create or replace function public.recent_street_sweeps(p_days integer default 30, p_limit integer default 300)
returns table (id uuid, name text, street text, latitude double precision, longitude double precision,
               started_at timestamptz, ended_at timestamptz, bags integer, photo_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, private.leaderboard_name(p.display_name, p.username), s.street, s.latitude, s.longitude,
         s.started_at, s.ended_at, s.bags::integer, s.photo_paths[cardinality(s.photo_paths)]
  from public.street_sweeps s
  join public.profiles p on p.id = s.user_id
  where s.status in ('submitted', 'approved')
    and s.started_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
  order by s.started_at desc
  limit greatest(1, least(coalesce(p_limit, 300), 1000));
$$;
revoke all on function public.recent_street_sweeps(integer, integer) from public;
grant execute on function public.recent_street_sweeps(integer, integer) to anon, authenticated;

-- Cheer (or un-cheer) someone else's sweep. Returns the new count.
create or replace function public.cheer_street_sweep(p_sweep_id uuid, p_cheer boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if not (select public.is_permanent_user()) then
    raise exception 'Sign in to cheer.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.street_sweeps s
    where s.id = p_sweep_id and s.status in ('submitted', 'approved') and s.user_id <> me
  ) then
    raise exception 'This sweep can''t be cheered.' using errcode = '42501';
  end if;
  if p_cheer then
    insert into public.street_sweep_cheers (sweep_id, user_id) values (p_sweep_id, me) on conflict do nothing;
  else
    delete from public.street_sweep_cheers where sweep_id = p_sweep_id and user_id = me;
  end if;
  return (select count(*)::integer from public.street_sweep_cheers where sweep_id = p_sweep_id);
end;
$$;
revoke all on function public.cheer_street_sweep(uuid, boolean) from public, anon;
grant execute on function public.cheer_street_sweep(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin review and points
-- ---------------------------------------------------------------------------

create or replace function public.admin_street_sweeps_to_review(p_limit integer default 50)
returns table (id uuid, profile_id uuid, name text, street text, place_label text, latitude double precision,
               longitude double precision, started_at timestamptz, ended_at timestamptz, bags integer,
               photo_paths text[], submitted_at timestamptz)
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
           s.latitude, s.longitude, s.started_at, s.ended_at, s.bags::integer, s.photo_paths, s.submitted_at
    from public.street_sweeps s
    join public.profiles p on p.id = s.user_id
    where s.status = 'submitted'
    order by s.submitted_at
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;
revoke all on function public.admin_street_sweeps_to_review(integer) from public, anon;
grant execute on function public.admin_street_sweeps_to_review(integer) to authenticated;

create or replace function public.review_street_sweep(p_sweep_id uuid, p_approve boolean, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  sweep public.street_sweeps;
begin
  if not (select public.is_cleanup_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  select * into sweep from public.street_sweeps where id = p_sweep_id for update;
  if not found or sweep.status <> 'submitted' then
    raise exception 'This sweep has already been reviewed.' using errcode = '22023';
  end if;

  update public.street_sweeps
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_at = now(), reviewed_by = auth.uid(),
        review_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
    where id = p_sweep_id;

  if p_approve then
    perform private.award_rank_point_event(sweep.user_id, 'sweep_completed', sweep.id, sweep.ended_at);
    -- Look up the sweep's town the same way as reports (one ~1 km cell, resolved by the community job).
    insert into private.community_cells (cell, latitude, longitude)
    values (round(sweep.latitude::numeric, 2) || ',' || round(sweep.longitude::numeric, 2),
            round(sweep.latitude::numeric, 2), round(sweep.longitude::numeric, 2))
    on conflict (cell) do nothing;
  end if;
  return case when p_approve then 'approved' else 'rejected' end;
end;
$$;
revoke all on function public.review_street_sweep(uuid, boolean, text) from public, anon;
grant execute on function public.review_street_sweep(uuid, boolean, text) to authenticated;

alter table public.rank_point_events drop constraint rank_point_events_source_points_check;
alter table public.rank_point_events add constraint rank_point_events_source_points_check check (
  (source_type = 'report_created' and points = 1)
  or (source_type = 'cleanup_completed' and points = 3)
  or (source_type = 'sweep_completed' and points = 3)
);

create or replace function private.award_rank_point_event(target_user_id uuid, target_source_type text, target_source_id uuid, target_created_at timestamp with time zone DEFAULT now())
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  awarded_points smallint;
  source_created_at timestamptz;
  report_record public.reports%rowtype;
begin
  if target_user_id is null or target_source_id is null then
    return;
  end if;

  if not exists (
    select 1
    from auth.users
    where id = target_user_id
      and coalesce(is_anonymous, false) is false
  ) then
    return;
  end if;

  -- Serialize awards for one user so concurrent validation callbacks cannot
  -- race the rolling cap or nearby-report check.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('rank-points:' || target_user_id::text, 0)
  );

  case target_source_type
    when 'report_created' then
      awarded_points := 1;

      select * into report_record
      from public.reports
      where id = target_source_id
        and user_id = target_user_id;

      if not found then
        raise check_violation using message = 'rank_report_source_invalid';
      end if;

      -- A report may remain visible and usable without earning rank credit.
      if report_record.funding_eligibility <> 'eligible' then
        return;
      end if;

      source_created_at := coalesce(
        report_record.created_at,
        target_created_at,
        now()
      );

      -- At most five validated report points in a rolling 24-hour window.
      if (
        select count(*)
        from public.rank_point_events
        where user_id = target_user_id
          and source_type = 'report_created'
          and created_at > source_created_at - interval '24 hours'
          and created_at <= source_created_at
      ) >= 5 then
        return;
      end if;

      -- Keep reports at newly dirty locations eligible, including locations
      -- whose earlier cleanup is complete, while withholding repeat-location
      -- rank credit inside a seven-day window. Twenty-five metres absorbs GPS
      -- drift without treating nearby, distinct litter as the same location.
      if report_record.latitude is not null
        and report_record.longitude is not null
        and exists (
          select 1
          from public.rank_point_events as events
          join public.reports as earlier_reports
            on earlier_reports.id = events.source_id
          where events.user_id = target_user_id
            and events.source_type = 'report_created'
            and events.source_id <> target_source_id
            and events.created_at > source_created_at - interval '7 days'
            and events.created_at <= source_created_at
            and earlier_reports.latitude is not null
            and earlier_reports.longitude is not null
            and 2 * 6371000 * pg_catalog.asin(
              pg_catalog.sqrt(
                least(
                  1::double precision,
                  pg_catalog.power(
                    pg_catalog.sin(
                      pg_catalog.radians(
                        (earlier_reports.latitude - report_record.latitude) / 2
                      )
                    ),
                    2
                  )
                  + pg_catalog.cos(pg_catalog.radians(report_record.latitude))
                  * pg_catalog.cos(pg_catalog.radians(earlier_reports.latitude))
                  * pg_catalog.power(
                    pg_catalog.sin(
                      pg_catalog.radians(
                        (earlier_reports.longitude - report_record.longitude) / 2
                      )
                    ),
                    2
                  )
                )
              )
            ) < 25
        ) then
        return;
      end if;

    when 'cleanup_completed' then
      awarded_points := 3;
      source_created_at := coalesce(target_created_at, now());

      if not exists (
        select 1
        from public.cleanup_attempts
        where id = target_source_id
          and cleaner_id = target_user_id
          and status = 'completed'
      ) then
        raise check_violation using message = 'rank_cleanup_source_invalid';
      end if;

    -- An admin-approved street sweep counts like a cleanup.
    when 'sweep_completed' then
      awarded_points := 3;
      source_created_at := coalesce(target_created_at, now());

      if not exists (
        select 1
        from public.street_sweeps
        where id = target_source_id
          and user_id = target_user_id
          and status = 'approved'
      ) then
        raise check_violation using message = 'rank_sweep_source_invalid';
      end if;
    else
      raise check_violation using message = 'rank_source_type_invalid';
  end case;

  insert into public.rank_point_events (
    user_id,
    source_type,
    source_id,
    points,
    created_at
  ) values (
    target_user_id,
    target_source_type,
    target_source_id,
    awarded_points,
    source_created_at
  )
  on conflict (source_type, source_id) do nothing;
end;
$function$;

create or replace function public.my_rank_point_events()
 returns table(kind text, points smallint, earned_at timestamp with time zone)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select
    case when events.source_type in ('cleanup_completed', 'sweep_completed') then 'clean' else 'report' end,
    events.points,
    events.created_at
  from public.rank_point_events as events
  where auth.uid() is not null
    and events.user_id = auth.uid()
  order by events.created_at, events.id
  limit 1000;
$function$;

-- Cleaner boards: approved sweeps count like cleanups, in the town their ~1 km cell resolved to.
create or replace function private.leaderboard_items(p_board text)
 returns table(profile_id uuid, community_id uuid, item_id uuid, counted_at timestamp with time zone)
 language sql
 stable security definer
 set search_path to ''
as $function$
      select e.user_id, rc.community_id, e.source_id, e.created_at
      from public.rank_point_events e
      join private.report_communities rc on rc.report_id = e.source_id
      where p_board = 'report' and e.source_type = 'report_created'
      union all
      select e.user_id, rc.community_id, e.source_id, e.created_at
      from public.rank_point_events e
      join public.cleanup_attempts a on a.id = e.source_id
      join private.report_communities rc on rc.report_id = a.report_id
      where p_board = 'clean' and e.source_type = 'cleanup_completed'
      union all
      select e.user_id, ca.community_id, e.source_id, e.created_at
      from public.rank_point_events e
      join public.street_sweeps s on s.id = e.source_id
      join private.community_cells cc on cc.cell = round(s.latitude::numeric, 2) || ',' || round(s.longitude::numeric, 2)
      join private.community_areas ca on ca.area_key = cc.area_key
      where p_board = 'clean' and e.source_type = 'sweep_completed' and ca.community_id is not null
      union all
      select c.contributor_id, rc.community_id, c.report_id, min(c.succeeded_at)
      from public.cleanup_contributions c
      join private.report_communities rc on rc.report_id = c.report_id
      where p_board = 'fund' and c.status in ('succeeded', 'paid_out')
        and c.refunded_at is null and c.contributor_id is not null and c.succeeded_at is not null
        and c.show_contributor_name is distinct from false
      group by c.contributor_id, rc.community_id, c.report_id;
    $function$;
