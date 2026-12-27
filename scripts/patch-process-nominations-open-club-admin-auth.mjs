/**
 * Use club_admin_grants (user_has_club_admin_permission) instead of user_is_club_admin().
 * Run after other process-nominations-open patches.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const indexPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "supabase",
  "functions",
  "process-nominations-open",
  "index.ts"
);

const MARKER = "CLUB_ADMIN_AUTH_V2";
const raw = fs.readFileSync(indexPath, "utf8");
const useCrlf = raw.includes("\r\n");
let text = useCrlf ? raw.replace(/\r\n/g, "\n") : raw;

if (text.includes(MARKER)) {
  console.log("club admin auth v2 already patched");
  process.exit(0);
}

const oldBlock = `  if (!authorized && (eventIdFilter || newsIdFilter || membershipIdFilter) && anonKey) {
    const authHeader = req.headers.get("authorization") || "";
    if (authHeader.startsWith("Bearer ")) {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await userClient.auth.getUser();
      if (userData?.user) {
        const { data: isAdmin } = await userClient.rpc("user_is_club_admin");
        if (isAdmin) {
          if (eventIdFilter) {
            const { data: eventRow } = await userClient
              .from("events")
              .select("id")
              .eq("id", eventIdFilter)
              .maybeSingle();
            if (eventRow?.id) authorized = true;
          }
          if (newsIdFilter) {
            const { data: newsRow } = await userClient
              .from("club_news")
              .select("id")
              .eq("id", newsIdFilter)
              .maybeSingle();
            if (newsRow?.id) authorized = true;
          }
          if (membershipIdFilter) {
            const { data: membershipRow } = await userClient
              .from("household_memberships")
              .select("id")
              .eq("id", membershipIdFilter)
              .maybeSingle();
            if (membershipRow?.id) authorized = true;
          }
        }
      }
    }
  }`;

const newBlock = `  /* ${MARKER} */
  if (!authorized && (eventIdFilter || newsIdFilter || membershipIdFilter || clubIdFilter) && anonKey) {
    const authHeader = req.headers.get("authorization") || "";
    if (authHeader.startsWith("Bearer ")) {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await userClient.auth.getUser();
      if (userData?.user) {
        const { data: isSuper } = await userClient.rpc("user_is_platform_superuser");
        const rpcCanAdminClub = async (clubId: string, permission: string) => {
          if (!clubId) return false;
          if (isSuper === true) return true;
          const { data: ok } = await userClient.rpc("user_has_club_admin_permission", {
            p_club_id: clubId,
            p_permission: permission,
          });
          return ok === true;
        };

        if (eventIdFilter) {
          const { data: eventRow } = await userClient
            .from("events")
            .select("id, club_id")
            .eq("id", eventIdFilter)
            .maybeSingle();
          if (eventRow?.club_id && (await rpcCanAdminClub(eventRow.club_id, "events"))) {
            authorized = true;
          }
        }
        if (!authorized && newsIdFilter) {
          const { data: newsRow } = await userClient
            .from("club_news")
            .select("id, club_id")
            .eq("id", newsIdFilter)
            .maybeSingle();
          if (newsRow?.club_id && (await rpcCanAdminClub(newsRow.club_id, "news"))) {
            authorized = true;
          }
        }
        if (!authorized && membershipIdFilter) {
          const { data: membershipRow } = await userClient
            .from("household_memberships")
            .select("id, club_id")
            .eq("id", membershipIdFilter)
            .maybeSingle();
          if (membershipRow?.club_id && (await rpcCanAdminClub(membershipRow.club_id, "membership"))) {
            authorized = true;
          }
        }
        if (!authorized && clubIdFilter && jobType === "membership_renewal") {
          if (await rpcCanAdminClub(clubIdFilter, "membership")) {
            authorized = true;
          }
        }
      }
    }
  }`;

if (!text.includes(oldBlock)) {
  console.error("legacy admin auth block not found — index.ts may already be on v2 or changed");
  process.exit(1);
}
text = text.replace(oldBlock, newBlock);

const out = useCrlf ? text.replace(/\n/g, "\r\n") : text;
fs.writeFileSync(indexPath, out, "utf8");
console.log("Patched club-scoped admin auth in", indexPath);