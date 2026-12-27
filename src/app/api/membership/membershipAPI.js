import { supabase } from "@/supabaseClient";
import { normalizeMembershipProductType } from "@/app/pages/profile/householdDriverLimits";
import { computePurchasedTermDates } from "@/app/lib/membershipRenewalTerms";

/**
 * Unified membership action API
 *
 * @param {Object} params
 * @param {"join"|"renew"|"upgrade"} params.action
 * @param {string} params.club_slug
 * @param {string} [params.membership_id] - required for renew
 * @param {string} params.membership_product_id - row from memberships table
 */
export async function applyMembership({
  action,
  club_slug,
  membership_id,
  membership_product_id,
}) {
  try {
    const { data, error } = await supabase.rpc("apply_membership", {
      action,
      club_slug,
      membership_id: membership_id ?? null,
      membership_product_id,
    });

    if (error) {
      console.error("apply_membership RPC error:", error);
    }

    return { data, error };
  } catch (err) {
    console.error("applyMembership error:", err);
    return { data: null, error: err };
  }
}

/**
 * Upgrade household membership to family without payment (testing).
 * TODO: Replace with paid checkout + apply_membership(action: "upgrade") when payments are enabled.
 */
/**
 * When payments are disabled, apply_membership may not upgrade non_member rows.
 * Applies the selected catalog product to the user's household row (testing / pre-paywall).
 */
export async function activateHouseholdMembershipFromProduct({
  membership_id,
  club_id,
  user_id,
  product,
  membership_renewal_settings = null,
  current_end_date = null,
  action = "renew",
}) {
  if (!membership_id || !club_id || !user_id || !product?.id) {
    return {
      data: null,
      error: new Error("Missing membership, club, user, or product for activation."),
    };
  }

  const membership_type = normalizeMembershipProductType(product.type);
  if (!membership_type || membership_type === "non_member") {
    return {
      data: null,
      error: new Error("Invalid membership product."),
    };
  }

  const patch = {
    membership_type,
    status: "active",
  };
  if (product.duration) patch.duration = product.duration;
  if (product.period) patch.period = product.period;

  const termDates = computePurchasedTermDates(product, membership_renewal_settings, {
    currentEndDate: action === "join" ? null : current_end_date,
    action,
  });
  patch.start_date = termDates.start_date;
  patch.end_date = termDates.end_date;

  try {
    const { data, error } = await supabase
      .from("household_memberships")
      .update(patch)
      .eq("id", membership_id)
      .eq("user_id", user_id)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("activateHouseholdMembershipFromProduct update error:", error);
      return { data: null, error };
    }

    if (!data) {
      return {
        data: null,
        error: new Error("Could not update your membership. Check club access."),
      };
    }

    const { error: linkError } = await supabase
      .from("drivers")
      .update({ membership_id })
      .eq("club_id", club_id)
      .is("membership_id", null)
      .eq("created_by", user_id);

    if (linkError) {
      console.warn("activateHouseholdMembershipFromProduct link drivers error:", linkError);
    }

    return { data, error: null };
  } catch (err) {
    console.error("activateHouseholdMembershipFromProduct error:", err);
    return { data: null, error: err };
  }
}

/**
 * Join flow: RPC first, then client activation if still non_member (no paywall yet).
 */
export async function applyMembershipJoinAndActivate({
  club_slug,
  membership_product_id,
  membership_id,
  club_id,
  user_id,
  product,
  membership_renewal_settings = null,
}) {
  const rpcResult = await applyMembership({
    action: "join",
    club_slug,
    membership_product_id,
  });

  if (rpcResult.error) {
    return rpcResult;
  }

  if (!membership_id || !user_id || !product) {
    return rpcResult;
  }

  const { data: row, error: readError } = await supabase
    .from("household_memberships")
    .select("membership_type")
    .eq("id", membership_id)
    .eq("user_id", user_id)
    .maybeSingle();

  if (readError) {
    console.warn("applyMembershipJoinAndActivate read error:", readError);
    return rpcResult;
  }

  if (row?.membership_type && row.membership_type !== "non_member") {
    return rpcResult;
  }

  return activateHouseholdMembershipFromProduct({
    membership_id,
    club_id,
    user_id,
    product,
    membership_renewal_settings,
    action: "join",
  });
}

export async function upgradeToFamilyMembership({
  membership_id,
  club_id,
  user_id,
}) {
  if (!membership_id || !club_id || !user_id) {
    return {
      data: null,
      error: new Error("Missing membership, club, or user for upgrade."),
    };
  }

  try {
    const { data, error } = await supabase
      .from("household_memberships")
      .update({
        membership_type: "family",
        status: "active",
      })
      .eq("id", membership_id)
      .eq("user_id", user_id)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("upgradeToFamilyMembership update error:", error);
      return { data: null, error };
    }

    if (!data) {
      return {
        data: null,
        error: new Error("Could not update your membership. Check club access."),
      };
    }

    const { error: linkError } = await supabase
      .from("drivers")
      .update({ membership_id })
      .eq("club_id", club_id)
      .is("membership_id", null)
      .eq("created_by", user_id);

    if (linkError) {
      console.warn("upgradeToFamilyMembership link drivers error:", linkError);
    }

    return { data, error: null };
  } catch (err) {
    console.error("upgradeToFamilyMembership error:", err);
    return { data: null, error: err };
  }
}
