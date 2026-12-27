import { supabase } from "@/supabaseClient";
import { PLATFORM_STAFF_CLUB_DETAIL_SELECT } from "@/app/lib/platformStaffClubs";
import { parseDirectoryProfile } from "@/app/lib/primaryClub";

async function exactCount(table, clubId) {
  const { count, error } = await supabase
    .from(table)
    .select("*", { count: "exact", head: true })
    .eq("club_id", clubId);
  if (error) return { count: null, error };
  return { count: count ?? 0, error: null };
}

export async function loadPlatformStaffClubBySlug(clubSlug) {
  if (!clubSlug) return { club: null, error: "missing_slug" };
  const { data, error } = await supabase
    .from("clubs")
    .select(PLATFORM_STAFF_CLUB_DETAIL_SELECT)
    .eq("slug", clubSlug)
    .maybeSingle();
  if (error) return { club: null, error };
  if (!data) return { club: null, error: "not_found" };
  return {
    club: {
      ...data,
      directory: parseDirectoryProfile(data.directory_profile),
    },
    error: null,
  };
}

export async function loadPlatformStaffClubStats(clubId) {
  if (!clubId) {
    return {
      memberships: null,
      drivers: null,
      events: null,
      errors: [],
    };
  }

  const [memberships, drivers, events] = await Promise.all([
    exactCount("household_memberships", clubId),
    exactCount("drivers", clubId),
    exactCount("events", clubId),
  ]);

  const errors = [memberships.error, drivers.error, events.error].filter(Boolean);

  return {
    memberships: memberships.count,
    drivers: drivers.count,
    events: events.count,
    errors,
  };
}