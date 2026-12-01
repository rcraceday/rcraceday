import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

type DriverRow = {
  driver_id: string;
  total_fee: number;
  paid: boolean;
  merchandise: Record<string, unknown>;
  entries: Array<{
    class_id: string;
    is_preference: boolean;
    order_index: number;
    is_practice?: boolean;
  }>;
};

type CheckoutPayload = {
  event_id: string;
  club_id: string;
  group_id: string;
  drivers: DriverRow[];
  credits?: {
    reduction_amount?: number;
    credit_applied?: number;
    reduction_notes?: string;
    applied_notes?: string;
    source_event_id?: string;
    applied_event_id?: string;
    refund_deadline?: string | null;
    expires_at?: string | null;
  };
  driver_class_updates?: Array<{
    driver_id: string;
    club_id: string;
    class_id: string;
    transponder_number?: string;
    chassis_manufacturer?: string;
  }>;
};

export async function finalizeNominationCheckout(
  admin: SupabaseClient,
  checkoutId: string,
  markPaid: boolean
) {
  const { data: checkout, error: loadError } = await admin
    .from("nomination_checkouts")
    .select("id, event_id, group_id, club_id, status, payload")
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

  const payload = (checkout.payload || {}) as CheckoutPayload;
  const eventId = payload.event_id || checkout.event_id;
  const groupId = payload.group_id || checkout.group_id;
  const drivers = Array.isArray(payload.drivers) ? payload.drivers : [];
  if (!eventId || !groupId || !drivers.length) {
    return { ok: false, error: "Checkout payload is incomplete." };
  }

  const { data: existing } = await admin
    .from("nominations")
    .select("id")
    .eq("event_id", eventId)
    .eq("group_id", groupId);

  const existingIds = (existing || []).map((row: { id: string }) => row.id);
  if (existingIds.length) {
    await admin.from("nomination_entries").delete().in("nomination_id", existingIds);
    await admin.from("nominations").delete().in("id", existingIds);
  }

  const insertRows = drivers.map((row) => ({
    event_id: eventId,
    driver_id: row.driver_id,
    group_id: groupId,
    club_id: payload.club_id || checkout.club_id,
    total_fee: row.total_fee,
    paid: markPaid,
    merchandise: {
      ...(row.merchandise || {}),
      checkout_id: checkoutId,
    },
  }));

  const { data: nominations, error: nomError } = await admin
    .from("nominations")
    .insert(insertRows)
    .select("id, driver_id");

  if (nomError || !nominations?.length) {
    return { ok: false, error: nomError?.message || "Unable to save nominations." };
  }

  const nomByDriver = new Map(
    nominations.map((n: { id: string; driver_id: string }) => [n.driver_id, n.id])
  );

  const entryRows: Array<Record<string, unknown>> = [];
  for (const driver of drivers) {
    const nominationId = nomByDriver.get(driver.driver_id);
    if (!nominationId) continue;
    for (const entry of driver.entries || []) {
      entryRows.push({
        nomination_id: nominationId,
        class_id: entry.class_id,
        is_preference: entry.is_preference === true,
        order_index: entry.order_index ?? 1,
        is_practice: entry.is_practice === true,
      });
    }
  }

  if (entryRows.length) {
    const { error: entryError } = await admin.from("nomination_entries").insert(entryRows);
    if (entryError) {
      return { ok: false, error: entryError.message || "Unable to save class entries." };
    }
  }

  const credits = payload.credits;
  if (credits && payload.club_id) {
    const clubId = payload.club_id;
    const round = (n: number) => Math.round(Number(n || 0) * 100) / 100;
    const reduction = round(credits.reduction_amount);
    const applied = round(credits.credit_applied);
    if (reduction > 0.005) {
      await admin.from("nomination_credits").insert({
        group_id: groupId,
        club_id: clubId,
        amount: reduction,
        source_event_id: credits.source_event_id || eventId,
        notes: credits.reduction_notes || null,
        refund_deadline: credits.refund_deadline || null,
        expires_at: credits.expires_at || null,
      });
    }
    if (applied > 0.005) {
      await admin.from("nomination_credits").insert({
        group_id: groupId,
        club_id: clubId,
        amount: -applied,
        applied_event_id: credits.applied_event_id || eventId,
        notes: credits.applied_notes || null,
      });
    }
  }

  const classUpdates = payload.driver_class_updates || [];
  for (const row of classUpdates) {
    if (!row.driver_id || !row.class_id || !row.club_id) continue;
    await admin.from("driver_classes").upsert(
      {
        driver_id: row.driver_id,
        club_id: row.club_id,
        class_id: row.class_id,
        transponder_number: row.transponder_number ?? "",
        chassis_manufacturer: row.chassis_manufacturer ?? "",
      },
      { onConflict: "driver_id,club_id,class_id" }
    );
  }

  const { error: updateError } = await admin
    .from("nomination_checkouts")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", checkoutId);

  if (updateError) {
    return { ok: false, error: updateError.message || "Unable to update checkout." };
  }

  return { ok: true, alreadyPaid: false };
}