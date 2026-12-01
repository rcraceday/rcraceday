// Deploy: supabase functions deploy finalize-nomination-pay-at-track

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { finalizeNominationCheckout } from "./finalizePayload.ts";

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
      .from("nomination_checkouts")
      .select("id, club_id, provider, status, amount_due")
      .eq("id", checkoutId)
      .maybeSingle();

    if (loadError || !checkout) {
      return json({ error: "Checkout not found." }, 404);
    }
    if (checkout.provider !== "pay_at_track") {
      return json({ error: "This checkout is not pay at track." }, 400);
    }

    const { data: club } = await admin
      .from("clubs")
      .select("payment_settings")
      .eq("id", checkout.club_id)
      .maybeSingle();
    const allow =
      club?.payment_settings &&
      typeof club.payment_settings === "object" &&
      (club.payment_settings as Record<string, unknown>).allow_pay_at_track === true;
    if (!allow) {
      return json({ error: "Pay at track is disabled for this club." }, 400);
    }

    const result = await finalizeNominationCheckout(admin, checkoutId, false);
    if (!result.ok) {
      return json({ error: result.error || "Unable to finalize." }, 500);
    }

    return json({ success: true, checkoutId });
  } catch (err) {
    console.error("finalize-nomination-pay-at-track", err);
    return json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});