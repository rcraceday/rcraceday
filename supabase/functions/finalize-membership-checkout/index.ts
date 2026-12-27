// supabase functions deploy finalize-membership-checkout

import { json, corsHeaders } from "./lib/http.ts";
import { adminClient, requireUser } from "./lib/supabaseAdmin.ts";
import { finalizeMembershipCheckout } from "./lib/finalizeMembership.ts";
import { retrieveConnectCheckoutSession } from "./lib/stripe.ts";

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
    const checkoutId = String(body?.checkoutId || "").trim();
    if (!checkoutId) return json({ error: "checkoutId is required." }, 400);

    const { data: checkout, error: loadError } = await admin
      .from("membership_checkouts")
      .select("id, user_id, club_id, group_id, status, provider, stripe_session_id")
      .eq("id", checkoutId)
      .maybeSingle();

    if (loadError || !checkout) {
      return json({ error: "Checkout not found." }, 404);
    }
    if (checkout.user_id !== user.id) {
      return json({ error: "Not allowed for this checkout." }, 403);
    }
    if (checkout.status === "paid") {
      return json({ success: true, status: "paid", alreadyPaid: true });
    }
    if (checkout.provider !== "stripe") {
      return json({ error: "Only Stripe checkouts can be confirmed here." }, 400);
    }

    const { data: club } = await admin
      .from("clubs")
      .select("stripe_connect_account_id")
      .eq("id", checkout.club_id)
      .maybeSingle();

    const connectedAccountId = club?.stripe_connect_account_id?.trim() || "";
    const sessionId = checkout.stripe_session_id?.trim() || "";
    if (!connectedAccountId || !sessionId) {
      return json({ error: "Checkout is missing Stripe session details." }, 400);
    }

    const session = await retrieveConnectCheckoutSession(connectedAccountId, sessionId);
    const paid =
      session.payment_status === "paid" ||
      session.payment_status === "no_payment_required";
    if (!paid) {
      return json({ error: "Payment is not complete yet." }, 409);
    }

    const result = await finalizeMembershipCheckout(admin, checkoutId);
    if (!result.ok) {
      return json({ error: result.error || "Unable to finalize membership." }, 500);
    }

    return json({ success: true, status: "paid", alreadyPaid: result.alreadyPaid === true });
  } catch (err) {
    console.error("finalize-membership-checkout", err);
    return json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});