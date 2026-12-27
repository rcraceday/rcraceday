import { formatEdgeFunctionInvokeError } from "@/app/lib/edgeFunctionErrors";
import { getPublicSiteOrigin } from "@/app/lib/publicAuthRedirect";

const CREATE_CHECKOUT = "create-nomination-checkout";
const FINALIZE_PAY_AT_TRACK = "finalize-nomination-pay-at-track";

async function invokeNominationCheckout(supabase, functionName, payload) {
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

export async function createNominationCheckout(supabase, payload) {
  return invokeNominationCheckout(supabase, CREATE_CHECKOUT, {
    ...payload,
    siteOrigin: payload?.siteOrigin || getPublicSiteOrigin(),
  });
}

export async function finalizePayAtTrackCheckout(supabase, { checkoutId }) {
  return invokeNominationCheckout(supabase, FINALIZE_PAY_AT_TRACK, { checkoutId });
}

export async function fetchNominationCheckoutStatus(supabase, checkoutId) {
  if (!checkoutId) return { status: null, error: null };
  const { data, error } = await supabase
    .from("nomination_checkouts")
    .select("id, status, paid_at, provider")
    .eq("id", checkoutId)
    .maybeSingle();
  if (error) {
    return { status: null, error: error.message || "Unable to load checkout status." };
  }
  return { status: data?.status || null, checkout: data, error: null };
}