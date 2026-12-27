-- Membership renewal reminders (in-app + push + email via process-nominations-open type=membership_renewal).
-- Run after create-notification-preferences.sql.
-- Patch + deploy:
--   node scripts/patch-process-nominations-open-membership-renewal.mjs
--   node scripts/patch-process-nominations-open-membership-auth.mjs
--   node scripts/patch-process-nominations-open-renewal-links.mjs
--   node scripts/patch-process-nominations-open-club-admin-auth.mjs
--   node scripts/patch-process-nominations-open-renewal-chat.mjs
--   node scripts/patch-process-nominations-open-renewal-windows.mjs
--   node scripts/patch-process-nominations-open-renewal-delivery.mjs
--   scripts/trigger-membership-renewal-on-expire.sql (immediate alert when end_date moves past)
--   supabase functions deploy process-nominations-open --no-verify-jwt

alter table public.household_memberships
  add column if not exists membership_renewal_notified jsonb not null default '{}'::jsonb;

comment on column public.household_memberships.membership_renewal_notified is
  'Keys expiring_30, expiring_7, expired map to end_date (ISO date) when that alert was sent for that term.';

create or replace function public.reset_membership_renewal_notified()
returns trigger
language plpgsql
as $$
begin
  if new.end_date is distinct from old.end_date
     or new.status is distinct from old.status then
    new.membership_renewal_notified := '{}'::jsonb;
  end if;
  return new;
end;
$$;

drop trigger if exists household_memberships_reset_renewal_notified on public.household_memberships;
create trigger household_memberships_reset_renewal_notified
  before update of end_date, status on public.household_memberships
  for each row
  execute function public.reset_membership_renewal_notified();