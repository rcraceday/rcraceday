/**
 * Gate membership renewal reminders on club renewal windows (full / half H1 / H2).
 * Requires scripts/edge-functions-connect/shared/membershipRenewalTerms.ts in function dir.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.dirname(root);
const indexPath = path.join(
  repoRoot,
  "supabase",
  "functions",
  "process-nominations-open",
  "index.ts"
);
const termsSrc = path.join(
  repoRoot,
  "scripts",
  "edge-functions-connect",
  "shared",
  "membershipRenewalTerms.ts"
);
const termsDest = path.join(
  repoRoot,
  "supabase",
  "functions",
  "process-nominations-open",
  "membershipRenewalTerms.ts"
);

fs.copyFileSync(termsSrc, termsDest);

const MARKER = "MEMBERSHIP_RENEWAL_WINDOWS";
const raw = fs.readFileSync(indexPath, "utf8");
const useCrlf = raw.includes("\r\n");
let text = useCrlf ? raw.replace(/\r\n/g, "\n") : raw;

if (!text.includes(MARKER)) {
  const importNeedle = `import { sendWebPushToUsers } from "./web_push.ts";`;
  const importInsert = `import { sendWebPushToUsers } from "./web_push.ts";
import {
  inferProductFromMembership,
  isMembershipRenewalOpen,
  mergeMembershipRenewalSettings,
} from "./membershipRenewalTerms.ts";`;

  if (!text.includes(importNeedle)) {
    console.error("web_push import not found");
    process.exit(1);
  }
  text = text.replace(importNeedle, importInsert);

  const selectNeedle = `"id, club_id, user_id, email, end_date, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name"`;
  const selectInsert = `"id, club_id, user_id, email, start_date, end_date, duration, period, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name"`;

  if (!text.includes(selectNeedle)) {
    console.error("renewal select columns not found");
    process.exit(1);
  }
  text = text.replace(selectNeedle, selectInsert);

  const loopStart = `      } else {
        for (const membership of renewalRows || []) {
          let kind = pickRenewalAlert(membership);
          if (forceResend && membershipIdFilter) {
            kind = renewalAlertForForce(membership) ?? kind ?? "expiring_7";
          }
          if (!kind) continue;

          const days = daysUntilEndDate(membership.end_date) ?? 0;
          let clubSlug = "";
          let clubName = "Club";
          if (membership.club_id) {
            const { data: clubRow } = await supabase
              .from("clubs")
              .select("slug, name")
              .eq("id", membership.club_id)
              .maybeSingle();
            clubSlug = clubRow?.slug ? String(clubRow.slug) : "";
            clubName = htmlToPlainText(clubRow?.name) || clubName;
          }`;

  const loopInsert = `      } else {
        const renewalSettingsByClub = new Map<
          string,
          { slug: string; name: string; settings: ReturnType<typeof mergeMembershipRenewalSettings> }
        >();

        for (const membership of renewalRows || []) {
          const days = daysUntilEndDate(membership.end_date) ?? 0;
          let clubSlug = "";
          let clubName = "Club";
          let clubRenewalSettings = mergeMembershipRenewalSettings(null);

          if (membership.club_id) {
            let cached = renewalSettingsByClub.get(membership.club_id);
            if (!cached) {
              const { data: clubRow } = await supabase
                .from("clubs")
                .select("slug, name, membership_renewal_settings")
                .eq("id", membership.club_id)
                .maybeSingle();
              cached = {
                slug: clubRow?.slug ? String(clubRow.slug) : "",
                name: htmlToPlainText(clubRow?.name) || "Club",
                settings: mergeMembershipRenewalSettings(clubRow?.membership_renewal_settings),
              };
              renewalSettingsByClub.set(membership.club_id, cached);
            }
            clubSlug = cached.slug;
            clubName = cached.name;
            clubRenewalSettings = cached.settings;
          }

          let kind = pickRenewalAlert(membership);
          if (forceResend && membershipIdFilter) {
            kind = renewalAlertForForce(membership) ?? kind ?? "expiring_7";
          }
          if (!kind) continue;

          /* ${MARKER} */
          if (kind !== "expired") {
            const inferredProduct = inferProductFromMembership(membership, clubRenewalSettings);
            if (
              !isMembershipRenewalOpen(
                clubRenewalSettings,
                inferredProduct,
                new Date(),
                membership.end_date
              )
            ) {
              continue;
            }
          }`;

  if (!text.includes(loopStart)) {
    console.error("renewal loop block not found — apply earlier renewal patches first");
    process.exit(1);
  }
  text = text.replace(loopStart, loopInsert);
}

const out = useCrlf ? text.replace(/\n/g, "\r\n") : text;
fs.writeFileSync(indexPath, out, "utf8");
console.log("Patched renewal windows in", indexPath);