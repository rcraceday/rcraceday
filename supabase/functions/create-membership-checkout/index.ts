// supabase functions deploy create-membership-checkout

import { json, corsHeaders } from "./lib/http.ts";
import { adminClient, requireUser } from "./lib/supabaseAdmin.ts";
import { platformFeeMembershipCents, roundMoney } from "./lib/fees.ts";
import { createConnectCheckoutSession, stripeLiveMode } from "./lib/stripe.ts";
import {
  assertHttpUrl,
  assertHttpsUrlsForLiveStripe,
  clubMembershipReturnUrl,
  resolveSiteOriginForConnect,
} from "./lib/siteUrl.ts";

function parsePaymentSettings(raw: unknown) {
  const base = { stripe_enabled: true };
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Record<string, unknown>;
  return { stripe_enabled: row.stripe_enabled !== false };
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
    const groupId = String(body?.groupId || "").trim();
    const clubSlug = String(body?.clubSlug || "").trim();
    const action = String(body?.action || "").trim() as "join" | "renew" | "upgrade";
    const membershipProductId = String(body?.membershipProductId || "").trim();
    const membershipId = String(body?.membershipId || "").trim();
    const currency = String(body?.currency || "aud").trim().toLowerCase();

    if (!clubId || !groupId || !membershipProductId || !membershipId) {
      return json(
        { error: "clubId, groupId, membershipId, and membershipProductId are required." },
        400
      );
    }
    if (!["join", "renew", "upgrade"].includes(action)) {
      return json({ error: "action must be join, renew, or upgrade." }, 400);
    }

    const { data: club, error: clubError } = await admin
      .from("clubs")
      .select(
        "id, slug, payment_settings, stripe_connect_account_id, stripe_connect_charges_enabled"
      )
      .eq("id", clubId)
      .maybeSingle();
    if (clubError || !club) return json({ error: "Club not found." }, 404);

    const settings = parsePaymentSettings(club.payment_settings);
    const connectReady =
      settings.stripe_enabled &&
      Boolean(club.stripe_connect_account_id?.trim()) &&
      club.stripe_connect_charges_enabled === true;

    const { data: product, error: productError } = await admin
      .from("memberships")
      .select("id, name, type, duration, period, price, club_id")
      .eq("id", membershipProductId)
      .maybeSingle();
    if (productError || !product) {
      return json({ error: "Membership product not found." }, 404);
    }
    if (product.club_id !== clubId) {
      return json({ error: "Product does not belong to this club." }, 400);
    }

    let amountDue = roundMoney(Number(product.price || 0));
    if (action === "upgrade") {
      const currentProductId = String(body?.currentMembershipProductId || "").trim();
      if (!currentProductId) {
        return json({ error: "currentMembershipProductId is required for upgrade." }, 400);
      }
      const { data: currentProduct, error: currentError } = await admin
        .from("memberships")
        .select("id, price, club_id, duration, period")
        .eq("id", currentProductId)
        .maybeSingle();
      if (currentError || !currentProduct) {
        return json({ error: "Current membership product not found." }, 404);
      }
      if (currentProduct.club_id !== clubId) {
        return json({ error: "Current product does not belong to this club." }, 400);
      }
      amountDue = roundMoney(
        Math.max(0, Number(product.price || 0) - Number(currentProduct.price || 0))
      );
    }
    const applicationFeeCents = platformFeeMembershipCents();

    const payload = {
      action,
      club_id: clubId,
      club_slug: clubSlug || club.slug || "",
      group_id: groupId,
      user_id: user.id,
      membership_id: membershipId,
      membership_product_id: membershipProductId,
      product_type: product.type,
      product_duration: product.duration ?? null,
      product_period: product.period ?? null,
    };

    if (amountDue <= 0.005) {
      return json({ error: "Use free membership flow when price is zero." }, 400);
    }
    if (!connectReady) {
      return json({ error: "Stripe Connect is not ready for this club." }, 400);
    }

    const { data: checkout, error: insertError } = await admin
      .from("membership_checkouts")
      .insert({
        club_id: clubId,
        group_id: groupId,
        user_id: user.id,
        status: "pending",
        provider: "stripe",
        currency,
        amount_due: amountDue,
        application_fee_cents: applicationFeeCents,
        payload,
      })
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
    const returnBase = clubMembershipReturnUrl(siteOrigin, slug, action);
    const successUrl = `${returnBase}?checkout=success&checkout_id=${checkoutId}&checkout_type=membership`;
    const cancelUrl = `${returnBase}?checkout=cancelled&checkout_id=${checkoutId}&checkout_type=membership`;
    assertHttpsUrlsForLiveStripe([successUrl, cancelUrl], livemode);
    assertHttpUrl(successUrl, "Stripe success URL");
    assertHttpUrl(cancelUrl, "Stripe cancel URL");

    const connectedAccountId = String(club.stripe_connect_account_id).trim();
    const session = await createConnectCheckoutSession({
      connectedAccountId,
      amountCents: Math.round(amountDue * 100),
      applicationFeeCents,
      currency,
      successUrl,
      cancelUrl,
      productName: product.name ? String(product.name) : "Club membership",
      customerEmail: user.email || undefined,
      metadata: {
        checkout_id: checkoutId,
        club_id: clubId,
        group_id: groupId,
        checkout_type: "membership",
      },
    });

    await admin
      .from("membership_checkouts")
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
    return json({ checkoutId, redirectUrl, provider: "stripe" });
  } catch (err) {
    console.error("create-membership-checkout", err);
    return json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});