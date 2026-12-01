# Nomination Checkout — Status & Next Steps

## Where things stand
[EventNominate.jsx](../../../app/pages/events/EventNominate.jsx) is the live "Nominate" page (`/:clubSlug/app/events/:eventId/nominate`). It now:

- Uses `PageTitle` (icon + "Nominate") and the shared `useTheme()` palette, matching `EventDetails.jsx`.
- Renders a Event Details-style card: gradient header with club logo + event name.
- Shows read-only event fields (type, track, class limit, preference limit, nominations open/close).
- Lists household drivers (name only — number/nickname removed).
- Per driver:
  - Multi-day events: one dropdown per day, options from that day's `classes_by_day` entry.
  - Single-day events: `class_limit` dropdowns from `event.classes`, resolved via `club_classes`.
  - Preference dropdown (if `preference_enabled`) built from the driver's selected classes.
  - Merchandise: interactive qty inputs + option-group dropdowns, respecting `included` / `compulsory` / `max_qty`.
  - Class add-ons: same pattern, filtered to add-ons whose `classes` intersect the driver's selected classes, respecting `required`.
- Totals use `calculateUserPricing` (`events-sections/calculatePricing.js`) for per_entry/tiered/per_class pricing, plus merchandise/add-on costs.
- Data-loading bug fixed: previously queried the never-populated `nomination_classes`/`event_classes` tables. Now reads classes from `events.classes_by_day` / `events.classes` + `club_classes` (the real schema per `docs/Developer/Admin/Admin CLasses.md` and `Admin Nominations.md`).
- Same `event_classes` → `club_classes` fix applied to `NominationsView.jsx` and `AdminEventNominations.jsx` so submitted nominations display class names correctly.

## Phase 1 (in repo — deploy SQL + Edge Functions to activate)
- **SQL:** `scripts/add-nomination-checkout-phase1.sql` — `clubs.payment_settings`, `club_payment_credentials`, `nomination_checkouts`.
- **Edge Functions:** `create-nomination-checkout`, `stripe-nomination-webhook`, `finalize-nomination-pay-at-track` (sources under `scripts/edge-functions-phase1/`, copied to `supabase/functions/`).
- **Admin:** **Settings → Payments** (`PaymentSettings.jsx`) — BYO keys, pay-at-track toggle.
- **Nominate:** Stripe redirect + return polling; pay-at-track pending row + finalize; zero-balance and legacy no-config clubs still use client confirm (stub) when neither online nor pay-at-track is configured.
- **PayPal:** create-checkout returns 501 until Orders API is implemented.
- Dead/legacy pages still exist but are **not routed** (safe to ignore or delete later): `src/app/pages/nominations/NominationsStart.jsx`, `NominationsReview.jsx`, `NominationsSelectClass.jsx`, `NominationsComplete.jsx`, `NominationsConfirmation.jsx`. `NominationsComplete.jsx` already references a `/api/payments/square|paypal/create-session` pattern that could be a useful reference shape for the real integration.

## To finish real payment integration
1. **Choose provider(s) and confirm requirements** — Stripe Checkout (redirect) is the simplest to implement; PayPal Orders API is the equivalent for PayPal.
2. **Add Supabase Edge Functions** under `supabase/functions/` (pattern to follow: `supabase/functions/lookup-membership`):
   - `create-checkout-session` — takes `{ eventId, driverSelections, total }`, creates a Stripe Checkout Session / PayPal Order server-side (using secret keys from env, never exposed to client), returns a redirect URL.
   - `payment-webhook` (Stripe) or order-capture endpoint (PayPal) — verifies payment succeeded server-side, then performs the actual `nominations`/`nomination_entries` insert (move the save logic out of the client and into this function so an unpaid nomination can never be marked `paid: true` from the browser).
3. **Env vars needed:** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (or PayPal client id/secret), plus a publishable/client key on the frontend.
4. **Frontend changes in `EventNominate.jsx`:**
   - Replace `startPayment()` stub with a call to `create-checkout-session`, then `window.location.href = data.redirectUrl`.
   - On return, land on a confirmation route (e.g. `/:clubSlug/app/events/:eventId/nominations`) that reads the saved nomination (already written server-side by the webhook) instead of re-submitting from the client.
   - Remove the client-side `paid: true` insert once the webhook/backend handles it.
5. **Testing:** Stripe test mode + PayPal sandbox; verify webhook signature validation; verify nominations are only created after confirmed payment.

## Product decisions (locked in)

1. **Online providers:** **Stripe and PayPal** (both on nominate + membership checkout where online pay is required).
2. **Who gets paid:** **The club** — each club configures **its own** Stripe and PayPal credentials (BYO merchant accounts). **Stripe Connect is not v1.** RCRaceDay platform billing (SaaS fee to clubs) is **later**, separate from member checkout.
3. **Membership:** **One-off annual** Checkout (`mode: payment`), not auto-renew subscriptions.
4. **Abandoned checkout:** **Pending row (B).** Create a pending nomination/membership checkout record when starting payment (unpaid). Webhook or admin marks `paid: true`. Member can **retry** Stripe/PayPal without re-entering the full form (same pending id in metadata).
5. **Pay at track:** **Club setting** `allow_pay_at_track`. When **enabled**, checkout offers **three** choices: **Stripe**, **PayPal**, and **Pay at track** (confirm nominations unpaid; club marks paid later). When **disabled**, only **Stripe** and **PayPal** — online payment required before finalize.

## Architecture implications (BYO per club)

- Store per-club payment config (e.g. on `clubs` or `club_payment_settings`): enabled flags, Stripe publishable key (client), secret + webhook secret (server only), PayPal client id/secret, `allow_pay_at_track`.
- Edge Functions load **that club’s** secrets when creating Checkout / PayPal order; metadata must include `club_id`, `event_id`, `checkout_id` (or pending row id).
- **Webhooks:** single platform endpoint; verify signature using the club’s stored webhook secret (from event metadata / account id lookup). Each club registers the URL in its own Stripe/PayPal dashboard.
- **Tax:** Stripe Tax per club account where used; document PayPal tax separately.
- **Invoicing:** Receipts from Checkout; no platform Invoicing API required for v1.

## Payment UI (nominations — target)

When club has online payments configured and `allow_pay_at_track` is true:

| Method | Member action | `paid` after confirm |
|--------|---------------|----------------------|
| Stripe | Redirect to Stripe Checkout; webhook completes pending row | `true` (webhook) |
| PayPal | Redirect to PayPal Checkout (Orders API); capture webhook | `true` (webhook) |
| Pay at track | No redirect; confirm saves pending → paid false | `false` until admin/track |

When `allow_pay_at_track` is false: show Stripe + PayPal only; block confirm until webhook path succeeds.

PayPal: **Checkout / Orders API** — same server-driven pattern as Stripe hosted Checkout.

## Open questions still

- Admin UI location for club payment credentials + pay-at-track toggle (likely **Admin → Settings** new card).
- Edge Functions service role: same pattern as `lookup-membership`.
- Membership renew/join: same three-option pattern where applicable.
