import { formatEdgeFunctionInvokeError } from "@/app/lib/edgeFunctionErrors";
import { getPublicSiteOrigin } from "@/app/lib/publicAuthRedirect";

const CREATE_MEMBERSHIP_CHECKOUT = "create-membership-checkout";
const FINALIZE_MEMBERSHIP_CHECKOUT = "finalize-membership-checkout";

async function invokeMembershipCheckout(supabase, functionName, payload) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return {
      data: null,
      error: {
        message: "Supabase is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).",
      },
    };
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError || !session?.access_token) {
    return { data: null, error: { message: "Sign in again, then retry." } };
  }

  const url = `${String(supabaseUrl).replace(/\/$/, "")}/functions/v1/${functionName}`;

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return {
      data: null,
      error: {
        message: formatEdgeFunctionInvokeError(
          { message: err?.message || "Failed to send a request to the Edge Function" },
          functionName
        ),
      },
    };
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      data: null,
      error: {
        message: formatEdgeFunctionInvokeError(
          { message: data?.error || `Edge Function returned ${response.status}` },
          functionName
        ),
      },
    };
  }

  return { data, error: null };
}

export async function createMembershipCheckout(supabase, payload) {
  return invokeMembershipCheckout(supabase, CREATE_MEMBERSHIP_CHECKOUT, {
    ...payload,
    siteOrigin: payload?.siteOrigin || getPublicSiteOrigin(),
  });
}

/**
 * For paid membership products, always use Stripe Checkout (server validates Connect).
 * Avoids skipping payment when the club row omits connect fields on the client.
 */
export async function redirectToMembershipCheckoutIfPaid(supabase, amountDue, checkoutPayload) {
  const price = Number(amountDue || 0);
  if (price <= 0.005) {
    return { skipped: true };
  }

  const { data, error } = await createMembershipCheckout(supabase, checkoutPayload);
  if (error) {
    return {
      skipped: false,
      error: error.message || "Unable to start checkout.",
    };
  }
  const redirectUrl =
    typeof data?.redirectUrl === "string" ? data.redirectUrl.trim() : "";
  if (!redirectUrl) {
    return {
      skipped: false,
      error: "Checkout did not return a payment URL.",
    };
  }
  window.location.href = redirectUrl;
  return { skipped: false, redirected: true };
}

/** After Stripe redirect, confirm payment and apply membership if webhook is delayed. */
export async function confirmMembershipCheckoutPaid(supabase, checkoutId) {
  return invokeMembershipCheckout(supabase, FINALIZE_MEMBERSHIP_CHECKOUT, {
    checkoutId,
  });
}

export async function fetchMembershipCheckoutStatus(supabase, checkoutId) {
  if (!checkoutId) return { status: null, error: null };
  const { data, error } = await supabase
    .from("membership_checkouts")
    .select("id, status, paid_at, provider")
    .eq("id", checkoutId)
    .maybeSingle();
  if (error) {
    return { status: null, error: error.message || "Unable to load checkout status." };
  }
  return { status: data?.status || null, checkout: data, error: null };
}