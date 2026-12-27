export const PLATFORM_STAFF_ADMIN_DAYS = 7;

export function isPlatformStaffAdminActive(club) {
  const raw = club?.platform_staff_admin_expires_at;
  if (!raw) return false;
  return new Date(raw).getTime() > Date.now();
}

export function platformStaffAdminExpiresAtDate(club) {
  const raw = club?.platform_staff_admin_expires_at;
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}