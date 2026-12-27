-- Legacy clubs used profiles.role = 'admin' without club_admin_grants rows.
-- Run BEFORE scripts/normalize-club-admin-profile-roles.sql.
-- Creates one full club_admin_grants row per (club, user) household membership.
--
-- Supabase SQL editor has no auth.uid(); club_admin_grants_enforce() blocks raw INSERT.
-- Disable that trigger for this maintenance window only (postgres / dashboard SQL).

alter table public.club_admin_grants disable trigger club_admin_grants_enforce_trigger;

insert into public.club_admin_grants (club_id, user_id, permissions)
select distinct
  hm.club_id,
  p.id,
  jsonb_build_object(
    'events', true,
    'nominations', true,
    'messages', true,
    'news', true,
    'membership', true,
    'drivers', true,
    'championships', true,
    'settings', true,
    'archives', true
  )
from public.profiles p
inner join public.household_memberships hm
  on hm.user_id = p.id
  and hm.club_id is not null
where lower(trim(coalesce(p.role, ''))) = 'admin'
  and not exists (
    select 1
    from public.club_admin_grants g
    where g.club_id = hm.club_id
      and g.user_id = p.id
  )
on conflict (club_id, user_id) do nothing;

alter table public.club_admin_grants enable trigger club_admin_grants_enforce_trigger;