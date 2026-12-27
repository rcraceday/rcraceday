-- Club admins belong in club_admin_grants, not profiles.role = 'admin'.
-- Run scripts/backfill-club-admin-grants-from-legacy-profile-admin.sql first if admins only had profiles.role.

update public.profiles p
set role = 'member'
where lower(trim(coalesce(p.role, ''))) = 'admin'
  and exists (
    select 1
    from public.club_admin_grants g
    where g.user_id = p.id
  );

-- Optional: list remaining profiles.role = 'admin' (should only be unmigrated staff → set to superuser manually).
-- select id, email, role from public.profiles where lower(trim(role)) = 'admin';