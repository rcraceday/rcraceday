-- RCRaceday staff dashboard: read clubs and club operational data (superuser only).
-- Run after scripts/admin-two-tier-superuser.sql.

drop policy if exists "clubs_select_platform_staff" on public.clubs;
create policy "clubs_select_platform_staff"
  on public.clubs
  for select
  to authenticated
  using (public.user_is_platform_superuser());

drop policy if exists "profiles_select_platform_staff_roster" on public.profiles;
create policy "profiles_select_platform_staff_roster"
  on public.profiles
  for select
  to authenticated
  using (
    public.user_is_platform_superuser()
    and lower(trim(coalesce(role, ''))) = 'superuser'
  );

drop policy if exists "household_memberships_select_platform_staff" on public.household_memberships;
create policy "household_memberships_select_platform_staff"
  on public.household_memberships
  for select
  to authenticated
  using (public.user_is_platform_superuser());

drop policy if exists "drivers_select_platform_staff" on public.drivers;
create policy "drivers_select_platform_staff"
  on public.drivers
  for select
  to authenticated
  using (public.user_is_platform_superuser());

drop policy if exists "events_select_platform_staff" on public.events;
create policy "events_select_platform_staff"
  on public.events
  for select
  to authenticated
  using (public.user_is_platform_superuser());