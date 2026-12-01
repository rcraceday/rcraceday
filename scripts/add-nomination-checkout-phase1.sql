-- Phase 1: club payment settings, credentials, pending nomination checkouts.
-- Run in Supabase SQL Editor after create-nominations-rls.sql.

-- ---------------------------------------------------------------------------
-- clubs.payment_settings (member-visible; no secrets)
-- ---------------------------------------------------------------------------

alter table public.clubs
  add column if not exists payment_settings jsonb not null default '{}'::jsonb;

comment on column public.clubs.payment_settings is
  'Online pay config: allow_pay_at_track, stripe_enabled, paypal_enabled, stripe_publishable_key, paypal_client_id.';

-- ---------------------------------------------------------------------------
-- club_payment_credentials (secrets; admin + service role only)
-- ---------------------------------------------------------------------------

create table if not exists public.club_payment_credentials (
  club_id uuid not null,
  stripe_secret_key text null,
  stripe_webhook_secret text null,
  paypal_client_secret text null,
  updated_at timestamptz not null default now(),
  constraint club_payment_credentials_pkey primary key (club_id),
  constraint club_payment_credentials_club_id_fkey
    foreign key (club_id) references public.clubs (id) on delete cascade
);

comment on table public.club_payment_credentials is
  'Per-club Stripe/PayPal secrets (BYO). Never exposed to members; Edge Functions use service role.';

alter table public.club_payment_credentials enable row level security;

drop policy if exists "club_payment_credentials_admin_select" on public.club_payment_credentials;
create policy "club_payment_credentials_admin_select"
  on public.club_payment_credentials
  for select
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'settings'));

drop policy if exists "club_payment_credentials_admin_upsert" on public.club_payment_credentials;
create policy "club_payment_credentials_admin_upsert"
  on public.club_payment_credentials
  for all
  to authenticated
  using (public.user_has_club_admin_permission(club_id, 'settings'))
  with check (public.user_has_club_admin_permission(club_id, 'settings'));

-- ---------------------------------------------------------------------------
-- nomination_checkouts (pending checkout rows — option B)
-- ---------------------------------------------------------------------------

create table if not exists public.nomination_checkouts (
  id uuid not null default gen_random_uuid(),
  club_id uuid not null,
  event_id uuid not null,
  group_id uuid not null,
  user_id uuid not null,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'cancelled', 'expired')),
  provider text not null
    check (provider in ('stripe', 'paypal', 'pay_at_track', 'free')),
  currency text not null default 'aud',
  amount_due numeric not null default 0,
  credit_applied numeric not null default 0,
  payload jsonb not null default '{}'::jsonb,
  stripe_session_id text null,
  stripe_payment_intent_id text null,
  paypal_order_id text null,
  paid_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nomination_checkouts_pkey primary key (id),
  constraint nomination_checkouts_club_id_fkey
    foreign key (club_id) references public.clubs (id) on delete cascade,
  constraint nomination_checkouts_event_id_fkey
    foreign key (event_id) references public.events (id) on delete cascade,
  constraint nomination_checkouts_group_id_fkey
    foreign key (group_id) references public.household_memberships (id) on delete cascade,
  constraint nomination_checkouts_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade
);

create index if not exists nomination_checkouts_event_group_idx
  on public.nomination_checkouts (event_id, group_id);

create index if not exists nomination_checkouts_stripe_session_idx
  on public.nomination_checkouts (stripe_session_id)
  where stripe_session_id is not null;

comment on table public.nomination_checkouts is
  'Pending nomination checkout payload; webhooks or pay-at-track finalize into nominations.';

alter table public.nomination_checkouts enable row level security;

drop policy if exists "nomination_checkouts_select_household" on public.nomination_checkouts;
create policy "nomination_checkouts_select_household"
  on public.nomination_checkouts
  for select
  to authenticated
  using (group_id in (select public.user_household_membership_ids()));

-- Inserts/updates from Edge (service role) only — no member write policies.