RCRaceDay — Development Guide
This document explains how to set up, run, debug, and safely extend the RCRaceDay codebase. It complements README.md (project overview) and ARCHITECTURE.md (provider + routing architecture).

The goal is to ensure a stable, predictable development workflow and prevent regressions in the multi‑club architecture.

🧰 Prerequisites
Node.js 18+

npm 9+

Git

Supabase project (URL + anon key)

VS Code (recommended)

📦 Install Dependencies

```bash
pnpm install
```

### Lockfile and production deploys (Cloudflare Pages)

Production builds run `pnpm install --frozen-lockfile`. If `package.json` and `pnpm-lock.yaml` diverge, **the deploy fails** and **the site stays on the last successful build** (often an older UI).

**Prevent this:**

1. Use **pnpm only** — do not run `npm install` (it can change `package.json` or create `package-lock.json`).
2. After any `package.json` change, run `pnpm install` and **commit `pnpm-lock.yaml` in the same commit**.
3. Before pushing, run `pnpm check` (frozen lockfile + production build) — same checks as GitHub Actions and Cloudflare.
4. GitHub Actions **CI** on `main` / PRs must pass before you rely on a deploy.

If CI or Cloudflare fails with `ERR_PNPM_OUTDATED_LOCKFILE`, run `pnpm install` locally, commit the updated lockfile, and push again.
🔐 Environment Variables
Create a .env file in the project root:

Code
VITE_SUPABASE_URL=your-url
VITE_SUPABASE_ANON_KEY=your-key

Optional, **local scripts only** (never `VITE_` — do not bundle in the PWA):

SUPABASE_SERVICE_ROLE_KEY=your-service-role-secret
VITE_SITE_URL=https://rcraceday.com
VITE_VAPID_PUBLIC_KEY=your-vapid-public-key
These values come from your Supabase project settings. Set `VITE_SITE_URL` to your canonical production origin (no trailing slash) so password-reset and signup emails always use the same host as Supabase **Redirect URLs** (avoids `www` vs apex mismatches that drop recovery tokens).

### Platform club directory (Phase 1)

Run `scripts/add-platform-directory-primary-club.sql` in the Supabase SQL editor. Then enable listing for each subscriber club, for example:

```sql
update public.clubs set platform_subscribed = true where slug in ('chargers-rc', 'rcraceday');
```

Admins can edit optional directory text under **Admin → Settings → Club Info**. The PWA uses `start_url` `/launch`, which opens the user’s **home club** (`profiles.primary_club_id` or `localStorage` `rcraceday.primaryClubSlug`), or `/` if none is set.

### Admin types

There are only two kinds of administrator:

| Type | Where it lives | Scope |
|------|----------------|--------|
| **Club admin** | `public.club_admin_grants` | One club only (permission keys per row) |
| **RCRaceday superuser** | `public.profiles.role = 'superuser'` | Every club; staff accounts only |

Club **Admin → Settings → Users** manages club admins via grants. It never promotes `profiles.role` to superuser.

**Superuser setup**

1. Run `scripts/admin-two-tier-superuser.sql` once in Supabase.
2. Run `scripts/add-profiles-role-superuser.sql` (allows `profiles.role = superuser`).
3. Run `scripts/add-platform-staff-admin-access.sql` (club consent + 7-day staff admin window).
4. Create or pick a staff login in **Authentication → Users**; ensure `profiles` exists.
5. Staff account `info@rcraceday.com`: set `profiles.role = superuser` via `scripts/grant-platform-super-admin.sql`, or run `node scripts/ensure-staff-superuser.mjs` with `SUPABASE_SERVICE_ROLE_KEY` and `STAFF_INITIAL_PASSWORD` in the shell (never commit the password).
6. Run `scripts/add-platform-staff-dashboard-rls.sql` so `/platform` can list clubs, staff, and club snapshots.
7. If club admins appear on **Staff** or have platform-wide powers, run `scripts/backfill-club-admin-grants-from-legacy-profile-admin.sql`, then `scripts/normalize-club-admin-profile-roles.sql`, then `scripts/platform-superuser-role-only.sql`. Club admins must stay `profiles.role = member` with rows in `club_admin_grants` only.
8. If **Admin → Settings → Users** fails to load names or permissions, run `scripts/fix-profiles-select-club-admin-grants.sql` (needed after `add-platform-staff-admin-access.sql` broke `user_is_club_admin()` for profile reads).

**SQL editor note:** one-off grant backfills disable `club_admin_grants_enforce_trigger` briefly because the dashboard has no `auth.uid()`. In-app changes still go through the trigger as a signed-in settings admin.

Sign in at `/` as a superuser → you are sent to **`/platform`** (RCRaceday dashboard). Open **Clubs** → **View** on a club for profile, counts, directory/Stripe/support status, and links to the member app and club admin (admin still needs the 7-day support window).

Staff cannot open a club’s **Admin** until a club **Settings** admin enables access under **Admin → Settings → System** (expires after 7 days).

### Global transponders (Phase 1)

Run in order in the Supabase SQL editor:

1. `scripts/add-user-transponders.sql`
2. `scripts/backfill-user-transponders-from-driver-classes.sql` (optional; imports existing class transponder text)

Users manage chips under **Settings → Account → My transponders**. Nominate and driver manager comboboxes suggest the same inventory at every club.

### Calendar poster events (no nominations)

To list an event on your club calendar without opening nominations here (for example NSW titles run by another club), run `scripts/add-event-calendar-poster.sql` in the Supabase SQL editor. In **Admin → Events**, enable **Calendar poster only** and optional **Link to host event**.

### Club-assets storage (event logos, branding uploads)

If club admins can upload images but **delete or replace** files in the logo picker never sticks, run `scripts/fix-club-assets-storage-rls.sql` in the Supabase SQL editor (after `create-club-admin-grants.sql`). Driver avatars under the same bucket also need `scripts/fix-driver-avatars-storage-rls.sql` when applicable.

### Global roster / platform people (Phase 2)

Run in order in the Supabase SQL editor:

1. `scripts/add-platform-people.sql`
2. `scripts/backfill-platform-people-from-drivers.sql` (optional; links existing `drivers` created by the account)

Users manage people under **Settings → Account → My racers**. New drivers created or imported from other clubs get `drivers.platform_person_id` when the migration is applied.

### Platform club directory (Phase 2 — geo & club type)

Phase 2 stores **environment** (`land` | `air` | `water`) and **venue location** (suburb, state, postcode, country, lat/lng) inside `clubs.directory_profile`. No new columns are required; optionally run `scripts/add-platform-directory-phase2-geo.sql` to refresh the column comment.

On `/`, racers can filter by club type and **Use my location** with a radius (25–200 km). Clubs need **latitude and longitude** in Club Info for radius search.

### Platform club directory (Phase 3 — discipline catalogue)

Run `scripts/add-platform-directory-phase3-disciplines.sql` in the Supabase SQL editor. This creates `platform_discipline_tags` (shared scale / surface / power / class vocabulary) and documents `directory_profile.discipline_slugs[]`.

Admins tick directory tags under **Admin → Settings → Club Info**. The club finder loads tags from the database (with an in-app fallback if the script has not been run yet). Racers combine tag filters with club type, geo, and name search.

In Supabase **Authentication → URL configuration**:

- **Site URL**: `https://rcraceday.com` (app root only — not a `/public/reset-password` path).
- **Redirect URLs** (add each club slug you use): `https://rcraceday.com/*/public/reset-password`, `https://rcraceday.com/*/public/login` (legacy confirm callbacks only), `https://rcraceday.com/`, `https://rcraceday.com/recover-password`, `https://rcraceday.com/reset-password` (redirects to `/recover-password`), `https://rcraceday.com/forgot-password`, and the same paths on `http://localhost:5173` for local testing. Password reset emails use **`redirectTo` → `/recover-password`**; keep both `/recover-password` and `/reset-password` allowed in Supabase during transition. **Email templates:** paste HTML from `scripts/supabase-email-*.html`. **Logo:** use `https://rcraceday.com/rcraceday_logo.png` only (file in `public/rcraceday_logo.png`) — do not use base64 in Supabase templates. **Reset password** link: `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`. Generate VAPID keys with `npx web-push generate-vapid-keys` (public key in `.env` **and** the production host env as `VITE_VAPID_PUBLIC_KEY`; private key only in Supabase Edge secrets as `VAPID_PRIVATE_KEY`, plus `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` e.g. `mailto:info@rcraceday.com`). Optional Edge secret `SITE_URL=https://rcraceday.com` is used as the tap target on push banners.

**Edge Functions** (`process-nominations-open`, `send-web-push`, `import-liverc-results`, `send-recovery-email`): each folder includes its own `web_push.ts` where needed (Supabase bundles one function at a time and does not ship `../_shared`). Deploy with CLI from the repo root:

- `supabase functions deploy process-nominations-open --no-verify-jwt`
- **Membership renewal notifications:** run `scripts/process-membership-renewal-notifications.sql` and `scripts/add-membership-renewal-windows.sql` (club `membership_renewal_settings`), then apply the `node scripts/patch-process-nominations-open-*.mjs` chain (renewal job, auth, links, chat, **renewal-windows**), redeploy `process-nominations-open`. Reminders (30d / 7d / expired) only fire for 30d/7d when the club renewal window is open for that household’s term (full year or half-year); expired always notifies. Cron batches order by nearest `end_date` (within 31 days) so expired members are not starved; run `scripts/trigger-membership-renewal-on-expire.sql` so updating `end_date` into the past queues an immediate job for that household. Paid renewals set the **next** term via `computePurchasedTermDates` (`membershipRenewalTerms` + `finalizeMembership`). Admins configure windows under **Admin → Settings → Membership**. The pg_cron job (`scripts/schedule-nominations-open-cron.sql`) processes renewals in the same run as nominations and club news. Members opt out per channel under **Settings → Notifications** (`membership_renewal_enabled`).
- `supabase functions deploy send-web-push`
- `supabase functions deploy import-liverc-results` (requires a logged-in user; JWT is sent by the app). `supabase/config.toml` sets `verify_jwt = false` for this function (auth is enforced in the handler) so browser **OPTIONS** preflight from `localhost` is not blocked. After changing the function, redeploy — v1 returned full HTML and can trigger **Failed to fetch** in the browser; current versions return parsed JSON only.
- `supabase functions deploy send-recovery-email --no-verify-jwt` — contact form, forgot-email, and confirmation-help mail.
- **Stripe Connect payments:** run `scripts/add-nomination-checkout-phase1.sql` and `scripts/add-stripe-connect-payments.sql`, sync Edge sources, then deploy:
  - `node scripts/sync-edge-functions-connect.mjs` (copies `scripts/edge-functions-connect/` → `supabase/functions/`)
  - `supabase functions deploy finalize-membership-checkout` (Stripe return confirms payment if webhook is delayed)
  - `supabase functions deploy create-nomination-checkout`
  - `supabase functions deploy create-membership-checkout`
  - `supabase functions deploy create-connect-account-link`
  - `supabase functions deploy get-connect-account-status`
  - `supabase functions deploy stripe-connect-webhook --no-verify-jwt`
  - `supabase functions deploy finalize-nomination-pay-at-track`
  - Supabase secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL` (same as `VITE_SITE_URL`), optional `PLATFORM_FEE_NOMINATION_CENTS` (default `25`, per class nomination), `PLATFORM_FEE_MEMBERSHIP_CENTS` (default `25`).
  - Stripe Dashboard (platform): enable Connect Express; webhook → `/functions/v1/stripe-connect-webhook` for `checkout.session.completed` and `account.updated` on connected accounts.
  - Clubs onboard under **Admin → Settings → Payments** (Connect); members pay via hosted Checkout on the connected account (club pays Stripe fees; RCRaceDay application fee per driver / per membership checkout).

#### Stripe live mode cutover

The frontend has **no** Stripe publishable key — only Supabase Edge Functions call Stripe using secrets. Going live is configuration plus Connect re-onboarding.

1. **Stripe Dashboard (live mode, not test)**  
   - Finish platform activation and Connect (Express).  
   - **Developers → API keys**: create or edit the **restricted** live key (`rk_live_…`) used as `STRIPE_SECRET_KEY` in Supabase. Use **Integrate / third-party** style keys with **no expiry**, not a short-lived AI-agent-only key. Webhooks use `STRIPE_WEBHOOK_SECRET`, not the API key.

   **Required permissions** (Stripe shows two columns: **Permissions** = your platform account, **Connect permissions** = connected club accounts). See [API permissions reference](https://docs.stripe.com/keys/permissions-reference).

   | Stripe row (search in key editor) | Permissions (platform) | Connect permissions |
   |-----------------------------------|--------------------------|---------------------|
   | **Accounts v2** → Merchant configuration | **Write** (`v2_account_merchant_write`) — creates/updates Express accounts via `/v2/core/accounts` | None |
   | **Accounts v2** → Merchant configuration | **Read** (optional, status checks) | None |
   | **Account Links** | **Write** (`account_link_write`) | None |
   | **Accounts** (Connect / v1 account objects) | **Read** (`connected_account_read`) — `syncClubConnectStatus` | None |
   | **Checkout Sessions** | None | **Write** + **Read** — hosted checkout on connected accounts |

   After editing permissions on an existing `rk_live_…`, the secret string stays the same; only create a new key if you rotate the secret.  
   - **Developers → Webhooks → Add endpoint** (live):  
     `https://<project-ref>.supabase.co/functions/v1/stripe-connect-webhook`  
     Enable **Listen to events on Connected accounts**.  
     Subscribe at least: `checkout.session.completed`, `account.updated`.  
     Copy the signing secret (`whsec_…`) for **this live endpoint** (not the test webhook secret).

2. **Supabase (linked project)** — from the repo root:

   ```bash
   supabase secrets set SITE_URL=https://rcraceday.com
   supabase secrets set STRIPE_SECRET_KEY=sk_live_xxxxxxxx
   supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxx
   ```

   Redeploy Connect functions after changing secrets (`node scripts/sync-edge-functions-connect.mjs` then `supabase functions deploy …` as listed above).

3. **Clubs** — test Connect accounts do not carry over. Either run `scripts/stripe-go-live-reset-club-connect.sql` once in the SQL editor, or each club admin uses **Create new Stripe connection** under **Admin → Settings → Payments** (after the updated `create-connect-account-link` is deployed). Clubs complete Stripe onboarding with **real** business and payout details.

4. **Smoke test** — one club Connect “Ready”, enable **online card checkout**, then a small live nomination or membership payment; confirm webhook delivery in Stripe and paid status in the app.

**Admin payment settings UI:** Club admins must only see **Stripe Connect** + toggles (no API secrets in the browser). Secrets belong in **Supabase Edge secrets** only. After deploying a frontend build from `main` (commit `97001ae` or later), run `scripts/remove-club-payment-credentials-browser-access.sql` so legacy BYO `club_payment_credentials` cannot be read via the old UI if a cached bundle is still open.
- `send-recovery-email` secrets:
  - **SMTP** (on Edge, ports **25 and 587 are blocked** — use **465** or your provider’s alternate port such as **2525** / **2587**): `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, optional `SMTP_PORT` (default `465`), `SMTP_SECURE`
  - **Resend (HTTPS)** fallback: `RESEND_API_KEY` (already used when `EMAIL_TRANSPORT=auto` and SMTP port is 587, or when SMTP send fails)
  - `EMAIL_TRANSPORT` — `auto` (default), `smtp`, or `resend`
  - `SUPPORT_MAIL_FROM` (must be allowed by your mail provider)

### Resend (recommended on Supabase Edge)

Supabase blocks outbound SMTP on ports **25** and **587**, so **Resend over HTTPS** is the simplest path for contact / forgot-email / confirmation-help mail.

1. **Resend account** — sign up at [resend.com](https://resend.com).
2. **Add domain** — Resend → **Domains** → add `rcraceday.com` (or your sending domain). Publish the **DNS records** (SPF, DKIM, optional DMARC) at your DNS host until Resend shows **Verified**.
3. **API key** — Resend → **API Keys** → create a key with **Sending** access (no need to store it in the frontend; Edge secrets only).
4. **Supabase secrets** (project `mvcttnmclrvaatdgzhpb` or your linked project):

   ```bash
   supabase secrets set RESEND_API_KEY=re_xxxxxxxx
   supabase secrets set SUPPORT_MAIL_FROM="RCRaceday <noreply@rcraceday.com>"
   supabase secrets set EMAIL_TRANSPORT=resend
   supabase functions deploy send-recovery-email --no-verify-jwt
   ```

   - **`SUPPORT_MAIL_FROM`** must use an address on the **verified** domain (e.g. `noreply@rcraceday.com`, `info@rcraceday.com`). The app still **delivers to** `info@rcraceday.com` (`supportEmail` in the function body); Resend only restricts who you send **from**.
   - Use `EMAIL_TRANSPORT=auto` if you also use SMTP on port **465** later; use `resend` to always send via Resend.
5. **Test** — submit `/contact` locally or on production; in DevTools → Network, `send-recovery-email` should return **200** with `"success": true`. Check **Resend → Emails** and the `info@rcraceday.com` inbox.
6. **Common 503 errors** — unverified domain, wrong `SUPPORT_MAIL_FROM`, or invalid/expired API key (Resend response text appears in the contact form error when the API returns JSON).

Inbound mail to `info@rcraceday.com` stays on your normal mailbox (Microsoft, Google, etc.); Resend is only for **outbound** support notifications from the app.

If the admin UI shows **Failed to send a request to the Edge Function**, confirm `VITE_SUPABASE_URL` matches the project where functions were deployed, check the browser Network tab for `/functions/v1/<function-name>`, and redeploy. For `process-nominations-open`, use `--no-verify-jwt` (auth is enforced inside the function). For **LiveRC import**, deploy `import-liverc-results` — the UI cannot fetch LiveRC directly from the browser. If the browser reports a **CORS** error on preflight, redeploy this function (stale/missing deploy or `verify_jwt` at the gateway often returns non-200 on `OPTIONS`).

Public support mail (`send-recovery-email`) is called via **raw `fetch`** (not `supabase.functions.invoke`) because the shared Supabase client sets a global `Prefer: count=exact` header that can break Edge Function CORS preflight.

▶️ Running the App Locally
Start the Vite dev server:

bash
npm run dev
The app will be available at:

Code
http://localhost:5173
First‑time local run checklist
Visit `/` → platform home; `/find-club` → club finder.

Log in at `/`, open a club → club access (`/…/public/claim-membership`) or app if already linked.

Refresh on any route → no crashes

Switch clubs → theme updates correctly

If any of these fail, check ARCHITECTURE.md for provider/routing rules.

🧭 Routing During Development
Platform routes
Code
/
/find-club
/forgot-password
/forgot-email
/recover-password   (password reset form; Supabase redirectTo)
/reset-password     (redirects to /recover-password; keep in Supabase allow list)
Club public routes (tenant context; sign-in is at `/`)
Code
/:clubSlug/public/claim-membership   (club access — link membership)
/:clubSlug/public/access             (alias)
/:clubSlug/public/login              (redirects to `/`; auth email callbacks only)
/:clubSlug/public/signup             (redirects to `/?signup=1`)
/:clubSlug/public/check-email
/:clubSlug/public/forgot-password
/:clubSlug/public/reset-password
These routes:

Load the club

Do not require user/profile/membership (except where the page itself needs a session)

Must render without waiting on membership providers

Private routes
Code
/:clubSlug/app/*
/:clubSlug/admin/*
These routes:

Require user + profile + membership

Redirect to login if user is null

Common local mistake
If you see a blank login page, it means:

ClubLayout is treating a public route like a private route

Or provider order was changed

Or routing order was changed

See ARCHITECTURE.md for the fix.

🏗️ Provider Debugging
Each provider logs its mount and loading state.
If something breaks, check the console in this order:

AuthProvider

ClubProvider

ProfileProvider

MembershipProvider

DriverProvider

If a provider logs before its prerequisites are ready, the provider order is wrong.

🧪 Testing Scenarios
Logged‑out tests
/chargers-rc/public/login → redirects to `/` (platform sign-in)

/chargers-rc/public/signup → redirects to `/?signup=1` with returnTo claim-membership

/chargers-rc/app → redirects to platform login with returnTo club access

/chargers-rc/app/admin → same as app (protected)

Logged‑in tests
/chargers-rc/app → loads home

/chargers-rc/app/profile → loads profile

/chargers-rc/app/events → loads events

/chargers-rc/app/admin → loads admin dashboard (if admin)

Visitor (non_member): first entry → membership benefits overlay; No thanks → home; member-only areas can show overlay again

Club switching
Switch clubs → theme updates

Refresh → stays on correct club

🧼 Code Style & Conventions
1. Full‑file changes only
Never send patches or partial diffs.
Always rewrite the full file when making structural changes.

2. Provider purity
Providers must:

Not assume data exists

Not run until prerequisites are ready

Not render children prematurely

3. Routing clarity
All routes must live under:

/public/*

/app/*

/admin/*

Never add new club‑scoped routes outside these groups.

4. No circular dependencies
If a provider depends on another provider, it must appear below it in AppProviders.jsx.

🧪 Adding New Pages
When adding a new page:

Decide if it’s public, private, or admin

Place it in the correct folder

Add it to the correct route group

Ensure it only uses hooks allowed for that route type

Allowed hooks by route type
Hook	Public	Private	Admin
useClub	✔️	✔️	✔️
useAuth	✔️	✔️	✔️
useProfile	❌	✔️	✔️
useMembership	❌	✔️	✔️
useDrivers	❌	✔️	✔️
🧱 Adding New Providers
If you add a provider:

Identify its dependencies

Insert it into AppProviders.jsx in the correct position

Update ARCHITECTURE.md

Ensure it never blocks public routes

🧪 Debugging Common Issues
Blank login page
Cause: ClubLayout treating public route as private
Fix: Check isPublicRoute logic in ClubLayout

“membership is null” crash
Cause: DriverProvider mounted before MembershipProvider
Fix: Check provider order in AppProviders.jsx

Infinite loading
Cause: A provider waiting for data that will never load
Fix: Check loading guards in providers

Wrong club theme
Cause: ClubProvider not loading before layout
Fix: Ensure ClubProvider wraps everything

🚢 Deployment Workflow
Build
bash
npm run build
Preview
bash
npm run preview
Deploy to Cloudflare Pages / Netlify / Vercel
Ensure SPA fallback is enabled

Ensure environment variables are set

Ensure /manifest.json and /service-worker.js are at root

Post‑deploy checklist
/ loads

/chargers-rc/public/login → redirects to `/` when logged out (auth callbacks still work with tokens in URL)

/chargers-rc/app loads when logged in with membership

Refresh on any route works

Switching clubs works

📘 Architecture Reference
See ARCHITECTURE.md for the full provider + routing diagram.