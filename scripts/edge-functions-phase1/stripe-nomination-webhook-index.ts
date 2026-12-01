// Deploy: supabase functions deploy stripe-nomination-webhook --no-verify-jwt

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { finalizeNominationCheckout } from "./finalizePayload.ts";

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL")?.trim();
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !key) throw new Error("Supabase service role is not configured.");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function parseStripeEvent(
  rawBody: string,
  signature: string,
  webhookSecret: string
) {
  const parts = signature.split(",").map((p) => p.trim());
  const timestamp = parts.find((p) => p.startsWith("t="))?.slice(2);
  const v1 = parts.find((p) => p.startsWith("v1="))?.slice(3);
  if (!timestamp || !v1) {
    throw new Error("Invalid Stripe signature header.");
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(webhookSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedPayload)
  );
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const constantTimeEqual = (a: string, b: string) => {
    if (a.length !== b.length) return false;
    let out = 0;
    for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return out === 0;
  };

  if (!constantTimeEqual(expected, v1)) {
    throw new Error("Stripe signature verification failed.");
  }

  return JSON.parse(rawBody) as {
    type: string;
    data: { object: Record<string, unknown> };
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    const admin = adminClient();
    const rawBody = await req.text();
    const signature = req.headers.get("stripe-signature") || "";

    let event: { type: string; data: { object: Record<string, unknown> } };
    try {
      const parsed = JSON.parse(rawBody);
      const meta = parsed?.data?.object?.metadata as Record<string, string> | undefined;
      const clubId = meta?.club_id;
      if (!clubId) throw new Error("Missing club_id in metadata.");
      const { data: creds } = await admin
        .from("club_payment_credentials")
        .select("stripe_webhook_secret")
        .eq("club_id", clubId)
        .maybeSingle();
      const secret = creds?.stripe_webhook_secret?.trim();
      if (!secret) throw new Error("Webhook secret not configured for club.");
      event = await parseStripeEvent(rawBody, signature, secret);
    } catch (verifyErr) {
      console.error("stripe-nomination-webhook verify", verifyErr);
      return new Response(
        verifyErr instanceof Error ? verifyErr.message : "Invalid webhook",
        { status: 400 }
      );
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const metadata = (session.metadata || {}) as Record<string, string>;
      const checkoutId = metadata.checkout_id;
      if (!checkoutId) {
        return new Response("Missing checkout_id", { status: 400 });
      }

      const result = await finalizeNominationCheckout(admin, checkoutId, true);
      if (!result.ok) {
        console.error("finalize failed", result.error);
        return new Response(result.error || "Finalize failed", { status: 500 });
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("stripe-nomination-webhook", err);
    return new Response(err instanceof Error ? err.message : "Webhook error", {
      status: 500,
    });
  }
});