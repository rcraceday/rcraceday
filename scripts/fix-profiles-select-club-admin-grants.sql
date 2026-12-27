-- Club Admin → Settings → Users loads profiles for grant holders and members.
-- add-platform-staff-admin-access.sql sets user_is_club_admin() to always false, which broke
-- profiles_select_club_admin if that migration was applied without this fix.

drop policy if exists "profiles_select_club_admin" on public.profiles;

create policy "profiles_select_club_admin"
  on public.profiles
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.club_admin_grants g
      inner join public.club_admin_grants g_target
        on g_target.club_id = g.club_id
       and g_target.user_id = profiles.id
      where g.user_id = auth.uid()
        and coalesce((g.permissions ->> 'settings')::boolean, false)
    )
    or exists (
      select 1
      from public.club_admin_grants g
      inner join public.household_memberships hm
        on hm.club_id = g.club_id
       and hm.user_id = profiles.id
      where g.user_id = auth.uid()
        and (
          coalesce((g.permissions ->> 'settings')::boolean, false)
          or coalesce((g.permissions ->> 'membership')::boolean, false)
        )
    )
    or exists (
      select 1
      from public.club_admin_grants g
      inner join public.household_memberships hm
        on hm.club_id = g.club_id
       and hm.user_id = auth.uid()
      inner join public.household_memberships hm_target
        on hm_target.club_id = g.club_id
       and hm_target.user_id = profiles.id
      inner join public.clubs c on c.id = g.club_id
      where g.user_id = auth.uid()
        and public.user_is_platform_superuser()
        and c.platform_staff_admin_expires_at is not null
        and c.platform_staff_admin_expires_at > now()
    )
  );