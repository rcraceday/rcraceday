import { formatEdgeFunctionInvokeError } from "@/app/lib/edgeFunctionErrors";
import { getPublicSiteOrigin } from "@/app/lib/publicAuthRedirect";

async function invokeStripeConnect(supabase, functionName, payload) {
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

export function createConnectAccountLink(
  supabase,
  { clubId, clubSlug, replaceConnectAccount = false }
) {
  return invokeStripeConnect(supabase, "create-connect-account-link", {
    clubId,
    clubSlug,
    siteOrigin: getPublicSiteOrigin(),
    ...(replaceConnectAccount ? { replaceConnectAccount: true } : {}),
  });
}

export function fetchConnectAccountStatus(supabase, { clubId }) {
  return invokeStripeConnect(supabase, "get-connect-account-status", { clubId });
}