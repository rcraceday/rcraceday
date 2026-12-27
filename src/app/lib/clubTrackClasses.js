/**
 * Classes on a track — same join strategy as TracksClassesSettings:
 * load club classes + all track assignments, merge in memory.
 */
async function fetchClubClassesForClub(supabase, clubId) {
  const withOrder = await supabase
    .from("club_classes")
    .select("id, name, description, order_index")
    .eq("club_id", clubId)
    .order("order_index", { ascending: true });

  if (!withOrder.error) return withOrder.data || [];

  console.warn("loadTrackAvailableClasses: club_classes (order_index)", withOrder.error);

  const byName = await supabase
    .from("club_classes")
    .select("id, name, description, order_index")
    .eq("club_id", clubId)
    .order("name", { ascending: true });

  if (byName.error) {
    console.warn("loadTrackAvailableClasses: club_classes", byName.error);
    return [];
  }
  return byName.data || [];
}

async function fetchClassesByIds(supabase, classIds, clubId) {
  if (!classIds.length) return [];

  let query = supabase
    .from("club_classes")
    .select("id, name, description, order_index")
    .in("id", classIds);

  if (clubId) query = query.eq("club_id", clubId);

  const { data, error } = await query.order("order_index", { ascending: true });
  if (!error) return (data || []).filter(Boolean);

  const fallback = await supabase
    .from("club_classes")
    .select("id, name, description")
    .in("id", classIds);

  return (fallback.data || []).filter(Boolean);
}

export async function loadTrackAvailableClasses(supabase, { trackId, clubId }) {
  if (!trackId || !supabase) return [];

  const trackKey = String(trackId);

  if (clubId) {
    const [classData, assignResult] = await Promise.all([
      fetchClubClassesForClub(supabase, clubId),
      supabase.from("club_track_classes").select("track_id, class_id"),
    ]);

    const classesById = {};
    (classData || []).forEach((row) => {
      classesById[row.id] = row;
    });

    if (!assignResult.error) {
      const result = [];
      const seen = new Set();
      for (const row of assignResult.data || []) {
        if (String(row.track_id) !== trackKey) continue;
        const cls = classesById[row.class_id];
        if (!cls || seen.has(cls.id)) continue;
        seen.add(cls.id);
        result.push(cls);
      }
      if (result.length) {
        result.sort(
          (a, b) =>
            (a.order_index ?? 999) - (b.order_index ?? 999) ||
            String(a.name || "").localeCompare(String(b.name || ""), undefined, {
              sensitivity: "base",
            })
        );
        return result;
      }
    } else {
      console.warn("loadTrackAvailableClasses: club_track_classes", assignResult.error);
    }
  }

  const { data: linkRows, error: linkError } = await supabase
    .from("club_track_classes")
    .select("class_id")
    .eq("track_id", trackId);

  if (linkError) {
    console.warn("loadTrackAvailableClasses: club_track_classes by track", linkError);
    return [];
  }

  const classIds = [...new Set((linkRows || []).map((row) => row.class_id).filter(Boolean))];
  return fetchClassesByIds(supabase, classIds, clubId);
}