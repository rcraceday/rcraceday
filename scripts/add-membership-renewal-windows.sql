-- Club-configurable membership renewal windows (full year + half-year terms).
-- Stored on clubs.membership_renewal_settings (jsonb). Used by app + Edge finalizeMembership + renewal notifications.

alter table public.clubs
  add column if not exists membership_renewal_settings jsonb not null default '{}'::jsonb;

comment on column public.clubs.membership_renewal_settings is
  'JSON: full/half_h1/half_h2 { renew_open, term_start, term_end: {month,day} }, reminder_days [30,7]. Empty object = app defaults (full year renew opens Nov 1 for next Jan–Dec; H1 and H2 half-year renewals open May 1 for the next half-year term).';