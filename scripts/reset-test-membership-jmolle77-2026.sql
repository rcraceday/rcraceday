-- Reset jmolle77@gmail.com: active 2026 calendar-year term, renewal window opens today (full year).
-- Run in Supabase SQL editor. Use before testing Stripe renew into 2027.

begin;

select id, club_id, email, status, start_date, end_date
from public.household_memberships
where lower(trim(email)) = lower(trim('jmolle77@gmail.com'));

update public.household_memberships
set
  status = 'active',
  start_date = '2026-01-01'::date,
  end_date = '2026-12-31'::date,
  membership_renewal_notified = '{}'::jsonb
where lower(trim(email)) = lower(trim('jmolle77@gmail.com'));

update public.clubs c
set membership_renewal_settings = jsonb_set(
  jsonb_set(
    coalesce(c.membership_renewal_settings, '{}'::jsonb),
    '{full,renew_open}',
    jsonb_build_object(
      'month',
      extract(month from current_date)::int,
      'day',
      extract(day from current_date)::int
    ),
    true
  ),
  '{full,term_start}',
  coalesce(c.membership_renewal_settings -> 'full' -> 'term_start', '{"month":1,"day":1}'::jsonb),
  true
)
from public.household_memberships hm
where hm.club_id = c.id
  and lower(trim(hm.email)) = lower(trim('jmolle77@gmail.com'));

select hm.id, hm.email, hm.status, hm.start_date, hm.end_date, c.slug, c.membership_renewal_settings
from public.household_memberships hm
join public.clubs c on c.id = hm.club_id
where lower(trim(hm.email)) = lower(trim('jmolle77@gmail.com'));

commit;