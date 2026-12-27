# Nomination & membership checkout (Stripe Connect)

## Architecture

- **Stripe Connect Express** per club (`clubs.stripe_connect_account_id`).
- **Direct charges** on the connected account with `application_fee_amount` ($0.25 AUD × class nominations — each non-preference class entry; $0.25 per membership checkout).
- **Pending rows:** `nomination_checkouts`, `membership_checkouts` → webhooks finalize server-side.
- **Pay at track:** optional via `payment_settings.allow_pay_at_track` (no card).

## SQL

1. `scripts/add-nomination-checkout-phase1.sql`
2. `scripts/add-stripe-connect-payments.sql`

## Edge Functions

Sources: `scripts/edge-functions-connect/` → `node scripts/sync-edge-functions-connect.mjs` → `supabase/functions/`.

| Function | Role |
|----------|------|
| `create-connect-account-link` | Admin onboarding |
| `get-connect-account-status` | Admin status refresh |
| `create-nomination-checkout` | Nominate Stripe redirect |
| `create-membership-checkout` | Join / renew / upgrade |
| `stripe-connect-webhook` | Payment + account sync |
| `finalize-nomination-pay-at-track` | Unpaid finalize |

## Member UI

- [`EventNominate.jsx`](../../../app/pages/events/EventNominate.jsx) — Stripe + pay at track.
- Membership join / renew / upgrade pages — paid flow when Connect ready and price &gt; 0.

## Admin UI

- [`PaymentSettingsCard.jsx`](../../../app/pages/admin/settings/components/PaymentSettingsCard.jsx) — Connect onboarding, pay at track, enable checkout.