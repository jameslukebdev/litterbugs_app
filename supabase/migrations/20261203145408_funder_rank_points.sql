-- Funding follows the payment's current state. Grouping by member and report
-- includes historical payments, handles retries and refunds, and gives every
-- funder of a shared cleanup their own point.
create view private.member_rank_events with (security_invoker = true) as
  select e.user_id, e.id as event_id,
         case when e.source_type in ('cleanup_completed', 'sweep_completed')
              then 'clean' else 'report' end as kind,
         e.points, e.created_at as earned_at
  from public.rank_point_events e
  union all
  select c.contributor_id, c.report_id, 'fund', 1::smallint, min(c.succeeded_at)
  from public.cleanup_contributions c
  join auth.users u on u.id = c.contributor_id
  where u.is_anonymous is not true
    and c.status in ('succeeded', 'paid_out')
    and c.succeeded_at is not null and c.refunded_at is null
  group by c.contributor_id, c.report_id;

revoke all on private.member_rank_events from public, anon, authenticated, service_role;

-- Anonymous display is a public attribution choice. Only the owner can see
-- the kind and date of a funding point. Public profiles expose a total.
create or replace function public.get_rank_points(target_user_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(e.points), 0)::integer
  from private.member_rank_events e where e.user_id = target_user_id;
$$;

create or replace function public.my_rank_point_events()
returns table(kind text, points smallint, earned_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.kind, e.points, e.earned_at
  from private.member_rank_events e where e.user_id = (select auth.uid())
  order by e.earned_at, e.event_id, e.kind
  limit 1000;
$$;

-- Public board: places, short names, rank points and scores. p_community null = global.
create or replace function public.community_leaderboard(
  p_community text,
  p_board text,
  p_period text default 'month',
  p_limit integer default 100
)
returns table (
  place integer,
  profile_id uuid,
  name text,
  score integer,
  rank_points integer,
  community_name text,
  community_path text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  community public.communities;
  zone text := 'America/New_York';
  starts timestamptz;
begin
  if p_board not in ('clean', 'report', 'fund') or p_period not in ('month', 'all') then
    raise exception 'Unknown board or period' using errcode = '22023';
  end if;
  if p_community is not null then
    select * into community from public.communities c where c.slug = p_community;
    if not found then return; end if;
    zone := community.time_zone;
  end if;
  starts := case when p_period = 'month' then private.community_month_start(zone) end;

  return query
    select (rank() over (order by s.score desc))::integer,
           s.profile_id,
           private.leaderboard_name(p.display_name, p.username),
           s.score,
           public.get_rank_points(s.profile_id),
           hc.name,
           hc.path
    from private.leaderboard_scores(community.id, p_board, starts, null) s
    join public.profiles p on p.id = s.profile_id
    left join public.communities hc on hc.id = s.home_community
    order by s.score desc, s.reached_at asc, 3
    limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;

-- Monthly winners for a community and board, newest first. Opted-out people are left out.
create or replace function public.community_past_champions(p_community text, p_board text, p_limit integer default 12)
returns table (month date, name text, score integer, rank_points integer, profile_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select ch.month,
         private.leaderboard_name(p.display_name, p.username),
         ch.score,
         public.get_rank_points(ch.profile_id),
         ch.profile_id
  from public.community_champions ch
  join public.communities c on c.id = ch.community_id and c.slug = p_community
  join public.profiles p on p.id = ch.profile_id and p.show_on_leaderboards
  where ch.board = p_board
  order by ch.month desc
  limit greatest(1, least(coalesce(p_limit, 12), 60));
$$;
