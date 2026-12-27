// supabase functions deploy stripe-connect-webhook --no-verify-jwt

import { adminClient } from "./lib/supabaseAdmin.ts";
import { parseStripeEvent, stripeWebhookSecret, syncClubConnectStatus } from "./lib/stripe.ts";
import { finalizeNominationCheckout } from "./lib/finalizeNomination.ts";
import { finalizeMembershipCheckout } from "./lib/finalizeMembership.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    const admin = adminClient();
    const rawBody = await req.text();
    const signature = req.headers.get("stripe-signature") || "";

    let event: Awaited<ReturnType<typeof parseStripeEvent>>;
    try {
      event = await parseStripeEvent(rawBody, signature, stripeWebhookSecret());
    } catch (verifyErr) {
      console.error("stripe-connect-webhook verify", verifyErr);
      return new Response(
        verifyErr instanceof Error ? verifyErr.message : "Invalid webhook",
        { status: 400 }
      );
    }

    if (event.type === "account.updated") {
      const account = event.data.object as { id?: string };
      const accountId = account.id;
      if (accountId) {
        const { data: club } = await admin
          .from("clubs")
          .select("id")
          .eq("stripe_connect_account_id", accountId)
          .maybeSingle();
        if (club?.id) {
          await syncClubConnectStatus(admin, club.id, accountId);
        }
      }
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as {
        metadata?: Record<string, string>;
      };
      const metadata = session.metadata || {};
      const checkoutId = metadata.checkout_id;
      const checkoutType = metadata.checkout_type || "nomination";
      if (!checkoutId) {
        return new Response("Missing checkout_id", { status: 400 });
      }

      if (checkoutType === "membership") {
        const result = await finalizeMembershipCheckout(admin, checkoutId);
        if (!result.ok) {
          console.error("membership finalize failed", result.error);
          return new Response(result.error || "Finalize failed", { status: 500 });
        }
      } else {
        const result = await finalizeNominationCheckout(admin, checkoutId, true);
        if (!result.ok) {
          console.error("nomination finalize failed", result.error);
          return new Response(result.error || "Finalize failed", { status: 500 });
        }
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("stripe-connect-webhook", err);
    return new Response(err instanceof Error ? err.message : "Webhook error", {
      status: 500,
    });
  }
});