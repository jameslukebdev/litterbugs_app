-- The sweep photo read policy queried public.street_sweeps directly, so every anonymous storage read
-- (all buckets: policies are OR'ed) failed with "permission denied for table street_sweeps".
-- Check visibility through a security definer function instead.
create or replace function public.sweep_photo_is_visible(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.street_sweeps s
    where object_name = any (s.photo_paths)
      and (s.status in ('submitted', 'approved') or s.user_id = (select auth.uid()) or (select public.is_cleanup_admin()))
  );
$$;
revoke all on function public.sweep_photo_is_visible(text) from public;
grant execute on function public.sweep_photo_is_visible(text) to anon, authenticated;

drop policy if exists "Visible sweep photos are readable" on storage.objects;
create policy "Visible sweep photos are readable" on storage.objects
  for select to public
  using (bucket_id = 'sweep_photos' and (select public.sweep_photo_is_visible(objects.name)));
