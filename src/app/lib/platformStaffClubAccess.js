import { isPlatformSuperuser } from "@/app/lib/adminPermissions";
import { sanitizeClubAppReturnPath } from "@/app/lib/publicAuthRedirect";
import { supabase } from "@/supabaseClient";

/** RCRaceday staff: no household_memberships / club member rows. */
export function bypassesClubMembership(profile) {
  return isPlatformSuperuser(profile);
}

export function staffClubEntryPath(clubSlug, returnTo) {
  const safe = sanitizeClubAppReturnPath(returnTo, clubSlug);
  if (safe) return safe;
  return `/${clubSlug}/app`;
}

export function navigateStaffClubEntry({ navigate, clubSlug, returnTo }) {
  navigate(staffClubEntryPath(clubSlug, returnTo), { replace: true });
  return true;
}

export async function userBypassesClubMembership(userId) {
  if (!userId) return false;
  const { data } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  return bypassesClubMembership(data);
}