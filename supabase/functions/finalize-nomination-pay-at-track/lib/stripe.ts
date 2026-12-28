export function stripeSecretKey() {
  const key = Deno.env.get("STRIPE_SECRET_KEY")?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is not configured.");
  return key;
}

/** Live Stripe keys cannot use http:// redirect URLs (e.g. localhost). */
export function stripeLiveMode() {
  const key = stripeSecretKey();
  return key.startsWith("sk_live_") || key.startsWith("rk_live_");
}

export function stripeWebhookSecret() {
  const key = Deno.env.get("STRIPE_WEBHOOK_SECRET")?.trim();
  if (!key) throw new Error("STRIPE_WEBHOOK_SECRET is not configured.");
  return key;
}

function stripeErrorMessage(data: unknown, status: number): string {
  if (!data || typeof data !== "object") return `Stripe error (${status})`;
  const d = data as Record<string, unknown>;
  const err = d.error;
  if (err && typeof err === "object") {
    const e = err as Record<string, unknown>;
    if (typeof e.message === "string" && e.message.trim()) return e.message;
  }
  if (typeof d.message === "string" && d.message.trim()) return d.message;
  const errors = d.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    const first = errors[0];
    if (first && typeof first === "object") {
      const fe = first as Record<string, unknown>;
      if (typeof fe.message === "string" && fe.message.trim()) return fe.message;
      if (typeof fe.code === "string" && fe.code.trim()) return fe.code;
    }
  }
  return `Stripe error (${status})`;
}

export async function createConnectCheckoutSession(opts: {
  connectedAccountId: string;
  amountCents: number;
  applicationFeeCents: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  customerEmail?: string;
  productName: string;
}) {
  const body = new URLSearchParams();
  body.set("mode", "payment");
  body.set("success_url", opts.successUrl);
  body.set("cancel_url", opts.cancelUrl);
  body.set("line_items[0][price_data][currency]", opts.currency);
  body.set("line_items[0][price_data][unit_amount]", String(opts.amountCents));
  body.set("line_items[0][price_data][product_data][name]", opts.productName);
  body.set("line_items[0][quantity]", "1");
  body.set(
    "payment_intent_data[application_fee_amount]",
    String(Math.max(0, opts.applicationFeeCents))
  );
  for (const [key, value] of Object.entries(opts.metadata)) {
    body.set(`metadata[${key}]`, value);
  }
  if (opts.customerEmail) body.set("customer_email", opts.customerEmail);

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Account": opts.connectedAccountId,
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Checkout session: ${stripeErrorMessage(data, res.status)}`);
  }
  return data as { id: string; url: string };
}

export async function retrieveConnectCheckoutSession(
  connectedAccountId: string,
  sessionId: string
) {
  const id = String(sessionId || "").trim();
  if (!id) throw new Error("Missing Stripe checkout session id.");
  const account = String(connectedAccountId || "").trim();
  if (!account) throw new Error("Missing connected account id.");

  const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(id)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`,
      "Stripe-Account": account,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Checkout retrieve: ${stripeErrorMessage(data, res.status)}`);
  }
  return data as { payment_status?: string; status?: string };
}

export async function parseStripeEvent(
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
    account?: string;
    data: { object: Record<string, unknown> };
  };
}

/** Stripe Accounts v2 — required when the platform uses Managed Risk (losses_collector: stripe). */
const STRIPE_ACCOUNTS_V2_VERSION =
  Deno.env.get("STRIPE_ACCOUNTS_V2_VERSION")?.trim() || "2026-12-16.preview";

export type ConnectAccountPrefill = {
  country?: string;
  contactEmail?: string;
  displayName?: string;
  businessUrl?: string;
};

function connectAccountPrefillPayload(prefill: ConnectAccountPrefill) {
  const countryCode = String(prefill.country || "AU").trim().toLowerCase();
  const payload: Record<string, unknown> = {
    dashboard: "express",
    identity: { country: countryCode },
    defaults: {
      responsibilities: {
        fees_collector: "stripe",
        losses_collector: "stripe",
      },
    },
    configuration: {
      merchant: {
        capabilities: {
          card_payments: { requested: true },
        },
      },
    },
  };
  const email = String(prefill.contactEmail || "").trim();
  if (email) payload.contact_email = email;
  const displayName = String(prefill.displayName || "").trim();
  if (displayName) payload.display_name = displayName;
  const businessUrl = String(prefill.businessUrl || "").trim();
  if (businessUrl || displayName) {
    const profile: Record<string, string> = {};
    if (businessUrl) profile.business_url = businessUrl;
    if (displayName) profile.doing_business_as = displayName;
    (payload.defaults as Record<string, unknown>).profile = profile;
  }
  return payload;
}

async function stripeV2AccountRequest(
  path: string,
  payload: Record<string, unknown>
) {
  const res = await fetch(`https://api.stripe.com/v2/core/accounts${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`,
      "Content-Type": "application/json",
      "Stripe-Version": STRIPE_ACCOUNTS_V2_VERSION,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const step = path ? "Accounts v2 update" : "Accounts v2 create";
    throw new Error(`${step}: ${stripeErrorMessage(data, res.status)}`);
  }
  return data as { id?: string };
}

export async function stripeCreateExpressAccount(prefill: ConnectAccountPrefill = {}) {
  const payload = connectAccountPrefillPayload(prefill);

  const data = await stripeV2AccountRequest("", payload);
  const id = typeof data?.id === "string" ? data.id : "";
  if (!id) throw new Error("Stripe did not return a connected account id.");
  return { id };
}

/** Re-apply club URL/name so Stripe onboarding is not blank for clubs without their own site. */
export async function stripePrefillConnectAccount(
  accountId: string,
  prefill: ConnectAccountPrefill
) {
  const id = String(accountId || "").trim();
  if (!id) return;
  const businessUrl = String(prefill.businessUrl || "").trim();
  const displayName = String(prefill.displayName || "").trim();
  const email = String(prefill.contactEmail || "").trim();
  const patch: Record<string, unknown> = {};
  if (email) patch.contact_email = email;
  if (displayName) patch.display_name = displayName;
  if (businessUrl || displayName) {
    const profile: Record<string, string> = {};
    if (businessUrl) profile.business_url = businessUrl;
    if (displayName) profile.doing_business_as = displayName;
    patch.defaults = { profile };
  }
  if (!Object.keys(patch).length) return;
  await stripeV2AccountRequest(`/${encodeURIComponent(id)}`, patch);
}

export async function stripeCreateAccountLink(opts: {
  accountId: string;
  refreshUrl: string;
  returnUrl: string;
}) {
  const body = new URLSearchParams();
  body.set("account", opts.accountId);
  body.set("refresh_url", opts.refreshUrl);
  body.set("return_url", opts.returnUrl);
  body.set("type", "account_onboarding");

  const res = await fetch("https://api.stripe.com/v1/account_links", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Account link: ${stripeErrorMessage(data, res.status)}`);
  }
  return data as { url: string };
}

export async function stripeRetrieveAccount(accountId: string) {
  const res = await fetch(`https://api.stripe.com/v1/accounts/${accountId}`, {
    headers: { Authorization: `Bearer ${stripeSecretKey()}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Account retrieve: ${stripeErrorMessage(data, res.status)}`);
  }
  return data as {
    id: string;
    charges_enabled: boolean;
    details_submitted: boolean;
  };
}

export function stripeAccountMissingError(message: string) {
  const m = message.toLowerCase();
  return (
    m.includes("no such account") ||
    m.includes("does not exist") ||
    (m.includes("account") && m.includes("not found"))
  );
}

export async function clearClubConnectInDb(
  admin: ReturnType<typeof import("https://esm.sh/@supabase/supabase-js@2").createClient>,
  clubId: string
) {
  await admin
    .from("clubs")
    .update({
      stripe_connect_account_id: null,
      stripe_connect_charges_enabled: false,
      stripe_connect_details_submitted: false,
      stripe_connect_onboarding_completed_at: null,
    })
    .eq("id", clubId);
}

export async function syncClubConnectStatus(
  admin: ReturnType<typeof import("https://esm.sh/@supabase/supabase-js@2").createClient>,
  clubId: string,
  accountId: string
) {
  const account = await stripeRetrieveAccount(accountId);
  const completedAt =
    account.charges_enabled && account.details_submitted
      ? new Date().toISOString()
      : null;
  await admin
    .from("clubs")
    .update({
      stripe_connect_charges_enabled: account.charges_enabled === true,
      stripe_connect_details_submitted: account.details_submitted === true,
      stripe_connect_onboarding_completed_at: completedAt,
    })
    .eq("id", clubId);
  return account;
}