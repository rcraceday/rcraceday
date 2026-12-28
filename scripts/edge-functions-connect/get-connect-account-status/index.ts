// supabase functions deploy get-connect-account-status

import { json, corsHeaders } from "./lib/http.ts";
import {
  adminClient,
  requireClubSettingsAdmin,
  requireUser,
} from "./lib/supabaseAdmin.ts";
import {
  clearClubConnectInDb,
  stripeAccountMissingError,
  syncClubConnectStatus,
} from "./lib/stripe.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  try {
    const admin = adminClient();
    const { user, error: authError } = await requireUser(req, admin);
    if (authError || !user) return json({ error: authError }, 401);

    const body = await req.json();
    const clubId = String(body?.clubId || "").trim();
    if (!clubId) return json({ error: "clubId is required." }, 400);

    const adminCheck = await requireClubSettingsAdmin(admin, user.id, clubId);
    if (!adminCheck.ok) return json({ error: adminCheck.error }, 403);

    const { data: club, error: clubError } = await admin
      .from("clubs")
      .select(
        "id, stripe_connect_account_id, stripe_connect_charges_enabled, stripe_connect_details_submitted, stripe_connect_onboarding_completed_at"
      )
      .eq("id", clubId)
      .maybeSingle();
    if (clubError || !club) return json({ error: "Club not found." }, 404);

    const accountId = String(club.stripe_connect_account_id || "").trim();
    if (accountId) {
      try {
        await syncClubConnectStatus(admin, clubId, accountId);
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
        if (stripeAccountMissingError(msg)) {
          await clearClubConnectInDb(admin, clubId);
        } else {
          throw syncErr;
        }
      }
    }

    const { data: refreshed } = await admin
      .from("clubs")
      .select(
        "stripe_connect_account_id, stripe_connect_charges_enabled, stripe_connect_details_submitted, stripe_connect_onboarding_completed_at"
      )
      .eq("id", clubId)
      .maybeSingle();

    return json({
      accountId: refreshed?.stripe_connect_account_id || null,
      chargesEnabled: refreshed?.stripe_connect_charges_enabled === true,
      detailsSubmitted: refreshed?.stripe_connect_details_submitted === true,
      onboardingCompletedAt: refreshed?.stripe_connect_onboarding_completed_at || null,
    });
  } catch (err) {
    console.error("get-connect-account-status", err);
    return json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});