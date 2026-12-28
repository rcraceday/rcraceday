-- Optional bulk reset when the platform moves from Stripe test mode to live mode.
-- Test Connect account IDs are invalid once Supabase secrets use sk_live_*.
-- Clubs re-onboard under Admin → Settings → Payments → Connect with Stripe
-- (or "Create new Stripe connection" after deploying the reconnect edge function).

update public.clubs
set
  stripe_connect_account_id = null,
  stripe_connect_charges_enabled = false,
  stripe_connect_details_submitted = false,
  stripe_connect_onboarding_completed_at = null
where stripe_connect_account_id is not null;