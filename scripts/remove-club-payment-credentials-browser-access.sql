-- Retire per-club BYO Stripe/PayPal secrets in the browser.
-- RCRaceday uses platform Stripe Connect + Supabase Edge secrets only.
-- Run in Supabase SQL Editor after deploying the Connect PaymentSettings UI.

drop policy if exists "club_payment_credentials_admin_select" on public.club_payment_credentials;
drop policy if exists "club_payment_credentials_admin_upsert" on public.club_payment_credentials;

revoke all on table public.club_payment_credentials from authenticated;
revoke all on table public.club_payment_credentials from anon;

-- Optional: wipe stored club secrets (platform keys live in Supabase Edge secrets).
-- delete from public.club_payment_credentials;

comment on table public.club_payment_credentials is
  'Deprecated BYO credentials table. No client access. Drop when safe.';