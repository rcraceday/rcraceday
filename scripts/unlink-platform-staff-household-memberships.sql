-- Optional cleanup: remove club membership links for RCRaceday staff accounts.
-- Staff should use profiles.role = superuser only — not household_memberships.
-- Edit the email list, then run in Supabase SQL editor.

update public.household_memberships hm
set user_id = null
from public.profiles p
where hm.user_id = p.id
  and lower(trim(p.role)) in ('superuser', 'admin')
  and lower(trim(p.email)) = lower(trim('info@rcraceday.com'));

-- Does not delete historical rows; only unlinks the login from the household.