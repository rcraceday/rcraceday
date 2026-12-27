-- Test: expire membership for jmolle77@gmail.com (Supabase SQL editor).
-- Default: past end_date but status still active → member card shows Expired, keeps /app access, and can open Renew + pay with Stripe.
-- Uncomment the "full expire" block to set status = expired (admin dashboard notice; member sent to claim-membership).

begin;

select id, club_id, email, status, start_date, end_date, membership_type, user_id
from public.household_memberships
where lower(trim(email)) = lower(trim('jmolle77@gmail.com'));

update public.household_memberships
set
  end_date = (current_date - interval '1 day')::date,
  status = 'active',
  membership_renewal_notified = '{}'::jsonb
where lower(trim(email)) = lower(trim('jmolle77@gmail.com'));

-- Full expire (blocks /app until join/claim — use only if testing that path):
-- update public.household_memberships
-- set
--   end_date = (current_date - interval '1 day')::date,
--   status = 'expired'
-- where lower(trim(email)) = lower(trim('jmolle77@gmail.com'));

select id, club_id, email, status, start_date, end_date, membership_type, user_id
from public.household_memberships
where lower(trim(email)) = lower(trim('jmolle77@gmail.com'));

commit;