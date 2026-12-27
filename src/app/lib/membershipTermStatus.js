/** Calendar-day membership end (YYYY-MM-DD), noon local to avoid UTC drift. */
export function parseMembershipEndDate(value) {
  if (!value) return null;
  const s = String(value).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function isMembershipPastEnd(membership, now = new Date()) {
  if (!membership || membership.is_life_member) return false;
  const end = parseMembershipEndDate(membership.end_date);
  if (!end) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  return today > endDay;
}

/** Status for labels and pills — may be expired when end_date passed but DB status is still active (renew grace). */
export function membershipDisplayStatus(membership, now = new Date()) {
  const stored = (membership?.status || "active").toLowerCase();
  if (membership?.is_life_member) {
    return stored === "pending" ? "pending" : "active";
  }
  if (stored === "expired") return "expired";
  if (isMembershipPastEnd(membership, now)) return "expired";
  return stored;
}