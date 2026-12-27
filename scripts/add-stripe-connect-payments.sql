-- Stripe Connect: club Express accounts, membership checkouts, nomination platform fees.
-- Prerequisite: scripts/add-nomination-checkout-phase1.sql

-- ---------------------------------------------------------------------------
-- clubs: Stripe Connect account fields
-- ---------------------------------------------------------------------------

alter table public.clubs
  add column if not exists stripe_connect_account_id text null;

alter table public.clubs
  add column if not exists stripe_connect_charges_enabled boolean not null default false;

alter table public.clubs
  add column if not exists stripe_connect_details_submitted boolean not null default false;

alter table public.clubs
  add column if not exists stripe_connect_onboarding_completed_at timestamptz null;

comment on column public.clubs.stripe_connect_account_id is
  'Stripe Connect Express account id (acct_...) for this club; funds settle to club.';

comment on column public.clubs.payment_settings is
  'allow_pay_at_track, stripe_enabled (optional toggle once Connect is ready). Legacy paypal/BYO keys ignored.';

-- ---------------------------------------------------------------------------
-- nomination_checkouts: platform fee audit
-- ---------------------------------------------------------------------------

alter table public.nomination_checkouts
  add column if not exists application_fee_cents integer not null default 0;

alter table public.nomination_checkouts
  add column if not exists nomination_unit_count integer not null default 0;

comment on column public.nomination_checkouts.nomination_unit_count is
  'Billable class nominations (non-preference entries) for platform fee audit.';

-- ---------------------------------------------------------------------------
-- membership_checkouts
-- ---------------------------------------------------------------------------

create table if not exists public.membership_checkouts (
  id uuid not null default gen_random_uuid(),
  club_id uuid not null,
  group_id uuid not null,
  user_id uuid not null,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'cancelled', 'expired')),
  provider text not null
    check (provider in ('stripe', 'free')),
  currency text not null default 'aud',
  amount_due numeric not null default 0,
  application_fee_cents integer not null default 0,
  payload jsonb not null default '{}'::jsonb,
  stripe_session_id text null,
  paid_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint membership_checkouts_pkey primary key (id),
  constraint membership_checkouts_club_id_fkey
    foreign key (club_id) references public.clubs (id) on delete cascade,
  constraint membership_checkouts_group_id_fkey
    foreign key (group_id) references public.household_memberships (id) on delete cascade,
  constraint membership_checkouts_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade
);

create index if not exists membership_checkouts_group_idx
  on public.membership_checkouts (group_id);

create index if not exists membership_checkouts_stripe_session_idx
  on public.membership_checkouts (stripe_session_id)
  where stripe_session_id is not null;

alter table public.membership_checkouts enable row level security;

drop policy if exists "membership_checkouts_select_household" on public.membership_checkouts;
create policy "membership_checkouts_select_household"
  on public.membership_checkouts
  for select
  to authenticated
  using (group_id in (select public.user_household_membership_ids()));