-- RCRaceday superuser (staff) — all clubs, all admin menus and RLS.
-- Club-only administrators must use public.club_admin_grants, not profiles.role.
--
-- 1. Create the login in Supabase Authentication → Users (or use an existing account).
-- 2. Ensure public.profiles exists (sign in once).
-- 3. Run scripts/admin-two-tier-superuser.sql and scripts/add-platform-staff-admin-access.sql.
-- 4. Run scripts/add-profiles-role-superuser.sql (allows role = superuser).
-- 5. Run the UPDATE below (SQL editor only — not from the club admin UI).

update public.profiles p
set role = 'superuser'
where lower(trim(p.email)) = lower(trim('info@rcraceday.com'));

select id, email, role, created_at
from public.profiles
where lower(trim(role)) in ('superuser', 'admin')
order by created_at;