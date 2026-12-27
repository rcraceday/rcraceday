-- Two admin tiers (run in Supabase SQL editor):
--
-- 1) Club admin — rows in public.club_admin_grants only; permissions apply to that club_id.
-- 2) RCRaceday superuser — public.profiles.role = 'superuser' (legacy 'admin' still honored).
--    Staff get full admin at every club via RLS helpers below; never grant superuser from club UI.
--
-- After migrating mistaken club-only accounts off profiles.role, use club_admin_grants with the
-- full permission preset instead.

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
      and lower(trim(coalesce(p.role, ''))) in ('superuser', 'admin')
  );
$$;

comment on function public.user_is_platform_superuser() is
  'RCRaceday staff account. Club admin data requires scripts/add-platform-staff-admin-access.sql consent per club.';

create or replace function public.user_is_full_club_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_is_platform_superuser();
$$;

create or replace function public.user_is_club_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_is_platform_superuser();
$$;

-- Guardrails: settings admins are club-scoped grants only (superusers are not counted per club).
create or replace function public.user_has_settings_admin_at_club(
  p_club_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.club_admin_grants g
    where g.club_id = p_club_id
      and g.user_id = p_user_id
      and coalesce((g.permissions ->> 'settings')::boolean, false)
  );
$$;

create or replace function public.club_settings_admin_count(p_club_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.club_admin_grants g
  where g.club_id = p_club_id
    and coalesce((g.permissions ->> 'settings')::boolean, false);
$$;

-- Optional: normalize legacy staff role name
-- update public.profiles set role = 'superuser' where lower(trim(role)) = 'admin';