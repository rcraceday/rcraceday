// supabase functions deploy create-connect-account-link

import { json, corsHeaders } from "./lib/http.ts";
import {
  adminClient,
  requireClubSettingsAdmin,
  requireUser,
} from "./lib/supabaseAdmin.ts";
import {
  clearClubConnectInDb,
  stripeCreateAccountLink,
  stripeCreateExpressAccount,
  stripeLiveMode,
  stripePrefillConnectAccount,
  syncClubConnectStatus,
} from "./lib/stripe.ts";
import {
  assertHttpUrl,
  assertHttpsUrlsForLiveStripe,
  clubAdminPaymentsUrl,
  clubBusinessUrlForStripe,
  resolveSiteOriginForConnect,
} from "./lib/siteUrl.ts";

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
    const clubSlug = String(body?.clubSlug || "").trim();
    if (!clubId) return json({ error: "clubId is required." }, 400);

    const adminCheck = await requireClubSettingsAdmin(admin, user.id, clubId);
    if (!adminCheck.ok) return json({ error: adminCheck.error }, 403);

    const { data: club, error: clubError } = await admin
      .from("clubs")
      .select("id, slug, name, short_name, website, contact_email, stripe_connect_account_id")
      .eq("id", clubId)
      .maybeSingle();
    if (clubError || !club) return json({ error: "Club not found." }, 404);

    const slug = clubSlug || club.slug || "";
    const livemode = stripeLiveMode();
    const siteOrigin = resolveSiteOriginForConnect(
      Deno.env.get("SITE_URL"),
      body?.siteOrigin,
      { stripeLiveMode: livemode }
    );
    const paymentsPath = clubAdminPaymentsUrl(siteOrigin, slug);
    const displayName = String(club.short_name || club.name || "").trim();
    const prefill = {
      country: "AU",
      contactEmail: club.contact_email,
      displayName,
      businessUrl: clubBusinessUrlForStripe(siteOrigin, slug, club.website),
    };

    const replaceConnectAccount = body?.replaceConnectAccount === true;

    let accountId = String(club.stripe_connect_account_id || "").trim();
    if (replaceConnectAccount && accountId) {
      await clearClubConnectInDb(admin, clubId);
      accountId = "";
    }

    if (!accountId) {
      const account = await stripeCreateExpressAccount(prefill);
      accountId = account.id;
      await admin
        .from("clubs")
        .update({ stripe_connect_account_id: accountId })
        .eq("id", clubId);
    }

    await stripePrefillConnectAccount(accountId, prefill);

    const refreshUrl = `${paymentsPath}?connect=refresh`;
    const returnUrl = `${paymentsPath}?connect=return`;
    assertHttpUrl(refreshUrl, "Stripe refresh URL");
    assertHttpUrl(returnUrl, "Stripe return URL");
    assertHttpsUrlsForLiveStripe([refreshUrl, returnUrl], livemode);

    const link = await stripeCreateAccountLink({
      accountId,
      refreshUrl,
      returnUrl,
    });
    if (!link?.url) {
      return json({ error: "Stripe did not return an onboarding URL." }, 500);
    }
    assertHttpUrl(link.url, "Stripe onboarding URL");

    await syncClubConnectStatus(admin, clubId, accountId);

    return json({ url: link.url, accountId });
  } catch (err) {
    console.error("create-connect-account-link", err);
    return json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});