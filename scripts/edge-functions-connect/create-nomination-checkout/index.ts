// supabase functions deploy create-nomination-checkout

import { json, corsHeaders } from "./lib/http.ts";
import { adminClient, requireUser } from "./lib/supabaseAdmin.ts";
import {
  amountsMatchClient,
  computeNominationAmounts,
  roundMoney,
} from "./lib/fees.ts";
import { createConnectCheckoutSession, stripeLiveMode } from "./lib/stripe.ts";
import {
  assertHttpUrl,
  assertHttpsUrlsForLiveStripe,
  clubEventNominateUrl,
  resolveSiteOriginForConnect,
} from "./lib/siteUrl.ts";

function parsePaymentSettings(raw: unknown) {
  const base = { allow_pay_at_track: false, stripe_enabled: true };
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Record<string, unknown>;
  return {
    allow_pay_at_track: row.allow_pay_at_track === true,
    stripe_enabled: row.stripe_enabled !== false,
  };
}

function connectReady(
  club: {
    stripe_connect_account_id?: string | null;
    stripe_connect_charges_enabled?: boolean | null;
  },
  settings: ReturnType<typeof parsePaymentSettings>
) {
  return (
    settings.stripe_enabled &&
    Boolean(club.stripe_connect_account_id?.trim()) &&
    club.stripe_connect_charges_enabled === true
  );
}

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
    const eventId = String(body?.eventId || "").trim();
    const groupId = String(body?.groupId || "").trim();
    const provider = String(body?.provider || "").trim();
    const clientAmountDue = roundMoney(Number(body?.amountDue || 0));
    const clientCreditApplied = roundMoney(Number(body?.creditApplied || 0));
    const currency = String(body?.currency || "aud").trim().toLowerCase();
    const clubSlug = String(body?.clubSlug || "").trim();
    const payload = body?.payload;

    if (!clubId || !eventId || !groupId || !payload) {
      return json({ error: "clubId, eventId, groupId, and payload are required." }, 400);
    }
    if (!["stripe", "pay_at_track"].includes(provider)) {
      return json({ error: "provider must be stripe or pay_at_track." }, 400);
    }

    const { data: club, error: clubError } = await admin
      .from("clubs")
      .select(
        "id, slug, payment_settings, stripe_connect_account_id, stripe_connect_charges_enabled"
      )
      .eq("id", clubId)
      .maybeSingle();
    if (clubError || !club) {
      return json({ error: "Club not found." }, 404);
    }

    const settings = parsePaymentSettings(club.payment_settings);
    const { nominationUnitCount, amountDue, creditApplied, applicationFeeCents } =
      computeNominationAmounts(payload);

    if (nominationUnitCount < 1) {
      return json({ error: "At least one nomination is required for checkout." }, 400);
    }

    const payloadAmountDue = roundMoney(Number(payload?.checkout_totals?.amount_due));
    if (
      payload?.checkout_totals?.amount_due != null &&
      !amountsMatchClient(amountDue, payloadAmountDue)
    ) {
      return json({ error: "Amount due does not match nomination totals." }, 400);
    }
    if (!amountsMatchClient(amountDue, clientAmountDue)) {
      return json({ error: "Amount due does not match nomination totals." }, 400);
    }
    if (!amountsMatchClient(creditApplied, clientCreditApplied)) {
      return json({ error: "Credit applied does not match payload." }, 400);
    }
    if (amountDue <= 0.005 && provider !== "pay_at_track") {
      return json({ error: "No payment due for this checkout." }, 400);
    }

    if (provider === "stripe" && !connectReady(club, settings)) {
      return json({ error: "Stripe Connect is not ready for this club." }, 400);
    }

    const checkoutInsert = {
      club_id: clubId,
      event_id: eventId,
      group_id: groupId,
      user_id: user.id,
      status: "pending",
      provider,
      currency,
      amount_due: amountDue,
      credit_applied: creditApplied,
      application_fee_cents: applicationFeeCents,
      nomination_unit_count: nominationUnitCount,
      payload,
    };

    const { data: checkout, error: insertError } = await admin
      .from("nomination_checkouts")
      .insert(checkoutInsert)
      .select("id")
      .single();

    if (insertError || !checkout?.id) {
      return json({ error: insertError?.message || "Unable to create checkout." }, 500);
    }

    const checkoutId = checkout.id as string;
    const slug = clubSlug || club.slug || "";
    const livemode = stripeLiveMode();
    const siteOrigin = resolveSiteOriginForConnect(
      Deno.env.get("SITE_URL"),
      body?.siteOrigin,
      { stripeLiveMode: livemode }
    );
    const basePath = clubEventNominateUrl(siteOrigin, slug, eventId);
    const successUrl = `${basePath}?checkout=success&checkout_id=${checkoutId}`;
    const cancelUrl = `${basePath}?checkout=cancelled&checkout_id=${checkoutId}`;
    assertHttpsUrlsForLiveStripe([successUrl, cancelUrl], livemode);
    assertHttpUrl(successUrl, "Stripe success URL");
    assertHttpUrl(cancelUrl, "Stripe cancel URL");

    if (provider === "pay_at_track") {
      if (!settings.allow_pay_at_track) {
        return json({ error: "Pay at track is not enabled for this club." }, 400);
      }
      return json({ checkoutId, provider, redirectUrl: null });
    }

    const connectedAccountId = String(club.stripe_connect_account_id).trim();
    const amountCents = Math.round(amountDue * 100);
    const session = await createConnectCheckoutSession({
      connectedAccountId,
      amountCents,
      applicationFeeCents,
      currency,
      successUrl,
      cancelUrl,
      productName: "Event nomination",
      customerEmail: user.email || undefined,
      metadata: {
        checkout_id: checkoutId,
        club_id: clubId,
        event_id: eventId,
        group_id: groupId,
        checkout_type: "nomination",
      },
    });

    await admin
      .from("nomination_checkouts")
      .update({
        stripe_session_id: session.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", checkoutId);

    const redirectUrl = typeof session.url === "string" ? session.url.trim() : "";
    if (!redirectUrl) {
      return json({ error: "Stripe did not return a checkout URL." }, 500);
    }
    assertHttpUrl(redirectUrl, "Stripe checkout URL");

    return json({
      checkoutId,
      redirectUrl,
      provider,
    });
  } catch (err) {
    console.error("create-nomination-checkout", err);
    return json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});