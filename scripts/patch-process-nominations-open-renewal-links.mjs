/**
 * Push uses in-app paths (not SITE_URL); renewal job embeds club slug; skip sends without slug.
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

const MARKER = "RENEWAL_LINK_FIX";
const raw = fs.readFileSync(indexPath, "utf8");
const useCrlf = raw.includes("\r\n");
let text = useCrlf ? raw.replace(/\r\n/g, "\n") : raw;

if (text.includes(MARKER)) {
  console.log("renewal link fix already applied");
  process.exit(0);
}

const pushNeedle = "      url: opts.linkUrl,";
const pushInsert = `      /* ${MARKER} */\n      url: opts.linkPath?.startsWith("/") ? opts.linkPath : opts.linkUrl,`;

if (!text.includes(pushNeedle)) {
  console.error("push url line not found");
  process.exit(1);
}
text = text.replace(pushNeedle, pushInsert);

const selectNeedle =
  '"id, club_id, user_id, email, end_date, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name"';
const selectInsert =
  '"id, club_id, user_id, email, end_date, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name, clubs ( slug, name )"';

if (!text.includes(selectNeedle)) {
  console.error("renewal select not found (already using embed?)");
  process.exit(1);
}
text = text.replace(selectNeedle, selectInsert);

const clubBlockNeedle = `          const days = daysUntilEndDate(membership.end_date) ?? 0;
          const { data: clubRow } = await supabase
            .from("clubs")
            .select("slug, name")
            .eq("id", membership.club_id)
            .maybeSingle();

          const clubSlug = clubRow?.slug || "";
          const clubName = htmlToPlainText(clubRow?.name) || "Club";`;

const clubBlockInsert = `          const days = daysUntilEndDate(membership.end_date) ?? 0;
          const clubEmbed = membership.clubs;
          const clubRecord = Array.isArray(clubEmbed) ? clubEmbed[0] : clubEmbed;
          let clubSlug = clubRecord?.slug ? String(clubRecord.slug) : "";
          let clubName = htmlToPlainText(clubRecord?.name) || "Club";
          if (!clubSlug && membership.club_id) {
            const { data: clubRow } = await supabase
              .from("clubs")
              .select("slug, name")
              .eq("id", membership.club_id)
              .maybeSingle();
            clubSlug = clubRow?.slug ? String(clubRow.slug) : "";
            clubName = htmlToPlainText(clubRow?.name) || clubName;
          }
          if (!clubSlug) {
            console.error("membership renewal: missing club slug", membership.id, membership.club_id);
            continue;
          }`;

if (!text.includes(clubBlockNeedle)) {
  console.error("renewal club block not found");
  process.exit(1);
}
text = text.replace(clubBlockNeedle, clubBlockInsert);

text = text.replace(
  "const linkPath = clubSlug ? `/${clubSlug}/app/membership/renew` : \"/\";",
  "const linkPath = `/${clubSlug}/app/membership/renew`;"
);

const out = useCrlf ? text.replace(/\n/g, "\r\n") : text;
fs.writeFileSync(indexPath, out, "utf8");
console.log("Patched renewal + push links in", indexPath);