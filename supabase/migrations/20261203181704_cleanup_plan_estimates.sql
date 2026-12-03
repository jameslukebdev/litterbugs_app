alter table public.reports add column cleanup_plan jsonb
  check (jsonb_typeof(cleanup_plan) = 'object' and octet_length(cleanup_plan::text) <= 2048);
grant select (cleanup_plan) on public.reports to anon, authenticated;
grant insert (cleanup_plan), update (cleanup_plan) on public.reports to authenticated;

CREATE OR REPLACE FUNCTION private.reserve_site_report(source_report_id uuid, new_report_id uuid, draft jsonb)
 RETURNS public.reports
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  source public.reports%rowtype;
  reserved public.reports%rowtype;
  current_id uuid;
  litter jsonb;
  presets jsonb;
begin
  if actor is null or not coalesce(public.is_permanent_user(), false) then
    raise insufficient_privilege using message = 'permanent_account_required';
  end if;
  select * into source from public.reports where id = source_report_id
    and is_published and not is_sample and moderated_at is null and cancelled_at is null
    and cleanup_state = 'completed' and nullif(trim(title), '') is not null;
  if not found then raise check_violation using message = 'completed_report_required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(source.cleanup_site_id::text, 0));
  select * into reserved from public.reports where id = new_report_id;
  if found then
    if reserved.user_id is distinct from actor or reserved.previous_report_id is distinct from source.id then
      raise insufficient_privilege using message = 'report_unavailable';
    end if;
    return reserved;
  end if;
  select id into current_id from public.reports where cleanup_site_id = source.cleanup_site_id
    and is_published and moderated_at is null and cancelled_at is null and expired_at is null
    and cleanup_state <> 'completed' and (cleanup_state <> 'available' or expires_at is null or expires_at > now())
    order by created_at desc, id desc limit 1;
  if current_id is not null then
    raise unique_violation using message = 'site_already_reported', detail = current_id::text;
  end if;
  if draft is null or jsonb_typeof(draft) <> 'object' then
    raise check_violation using message = 'invalid_report_details';
  end if;
  -- The ordinary web/mobile draft serializes unused choices as JSON null.
  litter := coalesce(nullif(draft->'litter_types','null'::jsonb),'[]'::jsonb);
  presets := coalesce(nullif(draft->'notes_presets','null'::jsonb),'[]'::jsonb);
  if jsonb_typeof(litter) <> 'array' or jsonb_typeof(presets) <> 'array' then
    raise check_violation using message = 'invalid_report_details';
  end if;
  if length(coalesce(draft->>'title','')) > 80 or length(coalesce(draft->>'notes_other','')) > 500
    or coalesce(draft->>'severity','') not in ('Low','Medium','High')
    or (jsonb_array_length(litter) = 0 and nullif(trim(draft->>'types'),'') is null) then
    raise check_violation using message = 'invalid_report_details';
  end if;
  insert into public.reports(id,user_id,title,latitude,longitude,litter_types,types,severity,cleanup_plan,notes_presets,notes_other,is_published,photo_paths,cleanup_site_id,previous_report_id)
  values (new_report_id,actor,coalesce(nullif(trim(draft->>'title'),''),source.title),source.latitude,source.longitude,
    array(select jsonb_array_elements_text(litter)),nullif(trim(draft->>'types'),''),draft->>'severity',nullif(draft->'cleanup_plan','null'::jsonb),
    array(select jsonb_array_elements_text(presets)),nullif(trim(draft->>'notes_other'),''),false,'{}',source.cleanup_site_id,source.id)
  returning * into reserved;
  return reserved;
end;
$function$;

CREATE OR REPLACE FUNCTION private.protect_funded_report_facts()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('anon', 'authenticated')
    and tg_op = 'DELETE'
    and old.funding_locked_at is not null then
    raise check_violation using message = 'funded_report_must_be_closed';
  end if;

  if current_user in ('anon', 'authenticated')
    and tg_op = 'UPDATE'
    and (
      new.funding_eligibility is distinct from old.funding_eligibility
      or new.funding_hold_reason is distinct from old.funding_hold_reason
      or new.funded_amount_cents is distinct from old.funded_amount_cents
      or new.funding_locked_at is distinct from old.funding_locked_at
      or new.funding_frozen_at is distinct from old.funding_frozen_at
      or new.renewal_status is distinct from old.renewal_status
      or new.renewal_decision_due_at is distinct from old.renewal_decision_due_at
      or new.original_photo_reviewed_at is distinct from old.original_photo_reviewed_at
    ) then
    raise insufficient_privilege using message = 'cleanup_financial_fields_are_server_managed';
  end if;

  if current_user in ('anon', 'authenticated')
    and tg_op = 'UPDATE'
    and old.funding_locked_at is not null
    and (
      new.title is distinct from old.title
      or new.latitude is distinct from old.latitude
      or new.longitude is distinct from old.longitude
      or new.severity is distinct from old.severity
      or new.cleanup_plan is distinct from old.cleanup_plan
      or new.photo_paths is distinct from old.photo_paths
      or new.litter_types is distinct from old.litter_types
      or new.notes_presets is distinct from old.notes_presets
      or new.notes_other is distinct from old.notes_other
      or new.types is distinct from old.types
    ) then
    raise check_violation using message = 'funded_report_facts_locked';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$function$;

-- Reviewed active reports at cutover. Leave completed and expired records intact.
update public.reports as r
set severity = 'Low', cleanup_plan = jsonb_build_object('hours', plan.hours, 'haul', plan.truck)
from (values
  ('fa3be7fc-c66c-485a-8920-236ff9e3eb48'::uuid, '4', false),
  ('fb747fe5-1cf8-4cb9-8df7-476f497a42dc'::uuid, '1', false),
  ('0715e5d1-20a4-44bf-b591-9eea1b37cf2a'::uuid, '2', false),
  ('1dacb763-610c-4914-8c54-8ec4b10cf97c'::uuid, '1.5', false),
  ('c1482a8c-329f-41d6-85bd-020916d32553'::uuid, '1.5', false),
  ('d3d2342a-f1f1-40e5-bfc2-e7738b0b7f3e'::uuid, '1', false),
  ('2eaeb4ee-3a16-4be6-bead-530b2e943954'::uuid, '4', true),
  ('61399aa5-fc7e-49a9-a568-4e628afea1fc'::uuid, '5', true),
  ('1ae0b564-10fa-4d91-b213-035c9dc27ab1'::uuid, '3', true),
  ('0afcbbdc-2ca3-4dc4-a6dd-9e187f46f065'::uuid, '2', false),
  ('cc554588-a747-4b28-8536-5bd3a3eebc59'::uuid, '3', false),
  ('07c9ac7e-bc36-4fc3-989b-81cbf0fc92d9'::uuid, '1.5', false),
  ('f5fadb31-f78a-4a2f-a4dc-351979581a2b'::uuid, '1', false)
) as plan(id, hours, truck)
where r.id = plan.id and r.is_published and not r.is_sample and r.moderated_at is null
  and r.cancelled_at is null and r.expired_at is null and r.cleanup_state <> 'completed'
  and (r.cleanup_state <> 'available' or r.expires_at is null or r.expires_at > now()) and r.cleanup_plan is null;
