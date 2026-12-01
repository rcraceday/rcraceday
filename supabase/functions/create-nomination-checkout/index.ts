// Deploy: supabase functions deploy create-nomination-checkout

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, prefer",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL")?.trim();
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !key) throw new Error("Supabase service role is not configured.");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function requireUser(req: Request, admin: ReturnType<typeof createClient>) {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return { user: null, error: "Authorization required." };
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) {
    return { user: null, error: "Invalid or expired session." };
  }
  return { user: data.user, error: null };
}

function parsePaymentSettings(raw: unknown) {
  const base = {
    stripe_enabled: false,
    paypal_enabled: false,
    stripe_publishable_key: "",
    paypal_client_id: "",
    allow_pay_at_track: false,
  };
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Record<string, unknown>;
  return {
    ...base,
    stripe_enabled: row.stripe_enabled === true,
    paypal_enabled: row.paypal_enabled === true,
    stripe_publishable_key: String(row.stripe_publishable_key || "").trim(),
    paypal_client_id: String(row.paypal_client_id || "").trim(),
    allow_pay_at_track: row.allow_pay_at_track === true,
  };
}

async function createStripeSession(opts: {
  secretKey: string;
  amountCents: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  customerEmail?: string;
}) {
  const body = new URLSearchParams();
  body.set("mode", "payment");
  body.set("success_url", opts.successUrl);
  body.set("cancel_url", opts.cancelUrl);
  body.set("line_items[0][price_data][currency]", opts.currency);
  body.set("line_items[0][price_data][unit_amount]", String(opts.amountCents));
  body.set("line_items[0][price_data][product_data][name]", "Event nomination");
  body.set("line_items[0][quantity]", "1");
  for (const [key, value] of Object.entries(opts.metadata)) {
    body.set(`metadata[${key}]`, value);
  }
  if (opts.customerEmail) body.set("customer_email", opts.customerEmail);

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error?.message === "string"
        ? data.error.message
        : `Stripe error (${res.status})`;
    throw new Error(message);
  }
  return data as { id: string; url: string };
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
    const amountDue = Math.round(Number(body?.amountDue || 0) * 100) / 100;
    const creditApplied = Math.round(Number(body?.creditApplied || 0) * 100) / 100;
    const currency = String(body?.currency || "aud").trim().toLowerCase();
    const clubSlug = String(body?.clubSlug || "").trim();
    const siteUrl = (Deno.env.get("SITE_URL") || "https://rcraceday.com").replace(/\/$/, "");
    const payload = body?.payload;

    if (!clubId || !eventId || !groupId || !payload) {
      return json({ error: "clubId, eventId, groupId, and payload are required." }, 400);
    }
    if (!["stripe", "paypal", "pay_at_track"].includes(provider)) {
      return json({ error: "provider must be stripe, paypal, or pay_at_track." }, 400);
    }
    if (amountDue <= 0.005 && provider !== "pay_at_track") {
      return json({ error: "No payment due for this checkout." }, 400);
    }

    const { data: club, error: clubError } = await admin
      .from("clubs")
      .select("id, slug, payment_settings")
      .eq("id", clubId)
      .maybeSingle();
    if (clubError || !club) {
      return json({ error: "Club not found." }, 404);
    }

    const settings = parsePaymentSettings(club.payment_settings);
    if (provider === "stripe" && !settings.stripe_enabled) {
      return json({ error: "Stripe checkout is not enabled for this club." }, 400);
    }
    if (provider === "paypal" && !settings.paypal_enabled) {
      return json({ error: "PayPal checkout is not enabled for this club." }, 400);
    }

    const { data: creds } = await admin
      .from("club_payment_credentials")
      .select("stripe_secret_key, paypal_client_secret")
      .eq("club_id", clubId)
      .maybeSingle();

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
    const basePath = slug
      ? `${siteUrl}/${slug}/app/events/${eventId}/nominate`
      : `${siteUrl}/app/events/${eventId}/nominate`;
    const successUrl = `${basePath}?checkout=success&checkout_id=${checkoutId}`;
    const cancelUrl = `${basePath}?checkout=cancelled&checkout_id=${checkoutId}`;

    if (provider === "pay_at_track") {
      if (!settings.allow_pay_at_track) {
        return json({ error: "Pay at track is not enabled for this club." }, 400);
      }
      return json({ checkoutId, provider, redirectUrl: null });
    }

    if (provider === "paypal") {
      return json(
        {
          error:
            "PayPal checkout is not implemented yet. Enable Stripe or pay at track for this club.",
          checkoutId,
        },
        501
      );
    }

    const stripeSecret = creds?.stripe_secret_key?.trim();
    if (!stripeSecret) {
      return json({ error: "Stripe secret key is not configured for this club." }, 400);
    }

    const amountCents = Math.round(amountDue * 100);
    const session = await createStripeSession({
      secretKey: stripeSecret,
      amountCents,
      currency,
      successUrl,
      cancelUrl,
      metadata: {
        checkout_id: checkoutId,
        club_id: clubId,
        event_id: eventId,
        group_id: groupId,
      },
      customerEmail: user.email || undefined,
    });

    await admin
      .from("nomination_checkouts")
      .update({
        stripe_session_id: session.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", checkoutId);

    return json({
      checkoutId,
      redirectUrl: session.url,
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