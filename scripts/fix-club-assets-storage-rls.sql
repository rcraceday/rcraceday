-- Club-assets bucket: allow club admins to insert/update/delete objects under their club folder.
-- Run in Supabase SQL editor when event logo delete/overwrite appears to work but files remain
-- in the logo picker (storage remove denied by RLS while the app only logged a warning).
--
-- Paths: {club_slug}/event-logos/..., {club_slug}/branding/..., etc.
-- Driver photos under {club_slug}/drivers/ keep policies in fix-driver-avatars-storage-rls.sql.

update storage.buckets
set public = true
where id = 'club-assets';

create or replace function public.club_id_from_club_assets_object_path(object_name text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select c.id
  from public.clubs c
  where c.slug = split_part(object_name, '/', 1)
     or c.id::text = split_part(object_name, '/', 1)
  limit 1;
$$;

create or replace function public.user_can_manage_club_asset_object(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.clubs c
    where (c.slug = split_part(object_name, '/', 1) or c.id::text = split_part(object_name, '/', 1))
      and (
        public.user_has_club_admin_permission(c.id, 'events')
        or public.user_has_club_admin_permission(c.id, 'settings')
        or public.user_has_club_admin_permission(c.id, 'news')
        or public.user_has_club_admin_permission(c.id, 'membership')
        or public.user_has_club_admin_permission(c.id, 'drivers')
      )
  );
$$;

grant execute on function public.club_id_from_club_assets_object_path(text) to authenticated;
grant execute on function public.user_can_manage_club_asset_object(text) to authenticated;

drop policy if exists "club_assets_public_read" on storage.objects;
create policy "club_assets_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'club-assets');

drop policy if exists "club_assets_club_admin_insert" on storage.objects;
create policy "club_assets_club_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'club-assets'
    and public.user_can_manage_club_asset_object(name)
  );

drop policy if exists "club_assets_club_admin_update" on storage.objects;
create policy "club_assets_club_admin_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'club-assets'
    and public.user_can_manage_club_asset_object(name)
  )
  with check (
    bucket_id = 'club-assets'
    and public.user_can_manage_club_asset_object(name)
  );

drop policy if exists "club_assets_club_admin_delete" on storage.objects;
create policy "club_assets_club_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'club-assets'
    and public.user_can_manage_club_asset_object(name)
  );