import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { computePurchasedTermDates } from "./membershipRenewalTerms.ts";

type MembershipPayload = {
  action: "join" | "renew" | "upgrade";
  club_id: string;
  club_slug: string;
  group_id: string;
  user_id: string;
  membership_id: string;
  membership_product_id: string;
  product_type?: string;
  product_duration?: string | null;
  product_period?: string | null;
};

function normalizeProductType(raw: string | undefined) {
  const value = String(raw || "").trim().toLowerCase();
  if (!value || value === "non_member") return null;
  return value;
}

export async function finalizeMembershipCheckout(
  admin: SupabaseClient,
  checkoutId: string
) {
  const { data: checkout, error: loadError } = await admin
    .from("membership_checkouts")
    .select("id, club_id, group_id, user_id, status, payload")
    .eq("id", checkoutId)
    .maybeSingle();

  if (loadError || !checkout) {
    return { ok: false, error: loadError?.message || "Checkout not found." };
  }
  if (checkout.status === "paid") {
    return { ok: true, alreadyPaid: true };
  }
  if (checkout.status !== "pending") {
    return { ok: false, error: `Checkout status is ${checkout.status}.` };
  }

  const payload = (checkout.payload || {}) as MembershipPayload;
  const membershipId = payload.membership_id || checkout.group_id;
  const userId = payload.user_id || checkout.user_id;
  const clubId = payload.club_id || checkout.club_id;
  const action = payload.action;

  if (!membershipId || !userId || !clubId || !action) {
    return { ok: false, error: "Membership checkout payload is incomplete." };
  }

  const { data: club, error: clubError } = await admin
    .from("clubs")
    .select("membership_renewal_settings")
    .eq("id", clubId)
    .maybeSingle();

  if (clubError) {
    return { ok: false, error: clubError.message || "Club not found." };
  }

  const { data: household, error: householdError } = await admin
    .from("household_memberships")
    .select("end_date")
    .eq("id", membershipId)
    .maybeSingle();

  if (householdError) {
    return { ok: false, error: householdError.message || "Household not found." };
  }

  const { data: product, error: productError } = await admin
    .from("memberships")
    .select("id, type, duration, period, price, club_id")
    .eq("id", payload.membership_product_id)
    .maybeSingle();

  if (productError || !product) {
    return { ok: false, error: productError?.message || "Membership product not found." };
  }
  if (product.club_id !== clubId) {
    return { ok: false, error: "Product does not belong to this club." };
  }

  const membershipType = normalizeProductType(product.type);
  if (!membershipType) {
    return { ok: false, error: "Invalid membership product type." };
  }

  const patch: Record<string, unknown> = {
    membership_type: action === "upgrade" ? "family" : membershipType,
    status: "active",
  };
  if (product.duration) patch.duration = product.duration;
  if (product.period) patch.period = product.period;

  const termDates = computePurchasedTermDates(product, club?.membership_renewal_settings, {
    currentEndDate: action === "join" ? null : household?.end_date ?? null,
    action,
  });
  patch.start_date = termDates.start_date;
  patch.end_date = termDates.end_date;

  const { data: updated, error: updateHmError } = await admin
    .from("household_memberships")
    .update(patch)
    .eq("id", membershipId)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();

  if (updateHmError || !updated) {
    return {
      ok: false,
      error: updateHmError?.message || "Unable to update household membership.",
    };
  }

  if (action === "join") {
    await admin
      .from("drivers")
      .update({ membership_id: membershipId })
      .eq("club_id", clubId)
      .is("membership_id", null)
      .eq("created_by", userId);
  }

  const { error: checkoutUpdateError } = await admin
    .from("membership_checkouts")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", checkoutId);

  if (checkoutUpdateError) {
    return {
      ok: false,
      error: checkoutUpdateError.message || "Unable to update membership checkout.",
    };
  }

  return { ok: true, alreadyPaid: false };
}