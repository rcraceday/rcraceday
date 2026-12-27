import { isPlatformStaffAdminActive } from "@/app/lib/platformStaffAdmin";

export const PLATFORM_STAFF_CLUB_SELECT =
  "id, slug, name, platform_subscribed, platform_staff_admin_expires_at, platform_staff_admin_enabled_at";

export const PLATFORM_STAFF_CLUB_DETAIL_SELECT =
  "id, slug, name, short_name, description, contact_email, website, phone, facebook, instagram, logo_url, platform_subscribed, platform_staff_admin_expires_at, platform_staff_admin_enabled_at, platform_staff_admin_enabled_by, directory_profile, payment_settings, stripe_connect_account_id, stripe_connect_charges_enabled, created_at";

export function staffAccessLabel(club, t) {
  if (isPlatformStaffAdminActive(club)) {
    const raw = club.platform_staff_admin_expires_at;
    const d = raw ? new Date(raw) : null;
    const date =
      d && !Number.isNaN(d.getTime())
        ? d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
        : "—";
    return t("platformStaff.clubs.supportActiveUntil", { date });
  }
  return t("platformStaff.clubs.supportOff");
}

export function sortClubsForStaffDashboard(clubs) {
  return [...(clubs || [])].sort((a, b) => {
    const nameA = String(a?.name || a?.slug || "").toLowerCase();
    const nameB = String(b?.name || b?.slug || "").toLowerCase();
    return nameA.localeCompare(nameB);
  });
}