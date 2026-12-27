-- Stop treating profiles.role = 'admin' as RCRaceday staff (club admins should be member + club_admin_grants).
-- Run after scripts/normalize-club-admin-profile-roles.sql and ensure staff accounts use role = superuser.

create or replace function public.user_is_platform_superuser()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) = 'superuser'
  );
$$;

comment on function public.user_is_platform_superuser() is
  'True when the signed-in user is RCRaceday staff (profiles.role = superuser). Club admins are not superusers.';

drop policy if exists "profiles_select_platform_staff_roster" on public.profiles;
create policy "profiles_select_platform_staff_roster"
  on public.profiles
  for select
  to authenticated
  using (
    public.user_is_platform_superuser()
    and lower(trim(coalesce(role, ''))) = 'superuser'
  );