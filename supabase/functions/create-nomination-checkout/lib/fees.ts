export function platformFeeNominationPerUnitCents() {
  const raw =
    Deno.env.get("PLATFORM_FEE_NOMINATION_CENTS")?.trim() ||
    Deno.env.get("PLATFORM_FEE_NOMINATION_PER_DRIVER_CENTS")?.trim();
  const n = raw ? Number(raw) : 25;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 25;
}

export function platformFeeMembershipCents() {
  const raw = Deno.env.get("PLATFORM_FEE_MEMBERSHIP_CENTS")?.trim();
  const n = raw ? Number(raw) : 25;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 25;
}

export function roundMoney(n: number) {
  return Math.round(Number(n || 0) * 100) / 100;
}

type EntryRow = {
  is_preference?: boolean;
  is_practice?: boolean;
};

type DriverRow = {
  total_fee?: number;
  entries?: EntryRow[];
};

type NominationPayload = {
  drivers?: DriverRow[];
  credits?: { credit_applied?: number };
  checkout_totals?: {
    prior_household_paid?: number;
    household_total?: number;
    amount_due?: number;
  };
};

export function countNominationUnits(payload: NominationPayload) {
  const drivers = Array.isArray(payload.drivers) ? payload.drivers : [];
  let units = 0;
  for (const driver of drivers) {
    const entries = Array.isArray(driver.entries) ? driver.entries : [];
    for (const entry of entries) {
      if (entry.is_preference === true) continue;
      if (entry.is_practice === true) continue;
      units += 1;
    }
  }
  return units;
}

export function computeNominationAmounts(payload: NominationPayload) {
  const drivers = Array.isArray(payload.drivers) ? payload.drivers : [];
  const nominationUnitCount = countNominationUnits(payload);
  const householdTotal = drivers.reduce(
    (sum, row) => sum + roundMoney(row.total_fee),
    0
  );
  const priorHouseholdPaid = roundMoney(payload.checkout_totals?.prior_household_paid);
  const creditApplied = roundMoney(payload.credits?.credit_applied);
  const amountDue = roundMoney(
    Math.max(0, householdTotal - priorHouseholdPaid - creditApplied)
  );
  const applicationFeeCents = nominationUnitCount * platformFeeNominationPerUnitCents();
  return { nominationUnitCount, amountDue, creditApplied, applicationFeeCents };
}

export function amountsMatchClient(
  expected: number,
  client: number,
  tolerance = 0.02
) {
  return Math.abs(roundMoney(expected) - roundMoney(client)) <= tolerance;
}