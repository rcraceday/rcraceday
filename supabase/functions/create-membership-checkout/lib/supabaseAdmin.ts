import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export function adminClient() {
  const url = Deno.env.get("SUPABASE_URL")?.trim();
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!url || !key) throw new Error("Supabase service role is not configured.");
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function requireUser(
  req: Request,
  admin: ReturnType<typeof createClient>
) {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return { user: null, error: "Authorization required." };
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) {
    return { user: null, error: "Invalid or expired session." };
  }
  return { user: data.user, error: null };
}

export async function requireClubSettingsAdmin(
  admin: ReturnType<typeof createClient>,
  userId: string,
  clubId: string
) {
  const { data, error } = await admin
    .from("club_admin_grants")
    .select("id, permissions")
    .eq("club_id", clubId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) {
    return { ok: false, error: "Club admin access required." };
  }
  const perms = data.permissions as Record<string, boolean> | string[] | null;
  const hasSettings =
    Array.isArray(perms)
      ? perms.includes("settings")
      : perms && typeof perms === "object" && perms.settings === true;
  if (!hasSettings) {
    return { ok: false, error: "Settings permission required." };
  }
  return { ok: true, error: null };
}