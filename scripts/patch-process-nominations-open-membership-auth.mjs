/**
 * Allows club admins to invoke membership renewal test sends (membershipId in body).
 * Run after patch-process-nominations-open-membership-renewal.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(
  root,
  "..",
  "supabase",
  "functions",
  "process-nominations-open",
  "index.ts"
);

const MARKER = "membershipIdFilter) && anonKey";
const raw = fs.readFileSync(indexPath, "utf8");
const useCrlf = raw.includes("\r\n");
let text = useCrlf ? raw.replace(/\r\n/g, "\n") : raw;

if (text.includes(MARKER)) {
  console.log("membership admin auth already patched");
  process.exit(0);
}

const needle = `  if (!authorized && (eventIdFilter || newsIdFilter) && anonKey) {`;
const insert = `  if (!authorized && (eventIdFilter || newsIdFilter || membershipIdFilter) && anonKey) {`;

if (!text.includes(needle)) {
  console.error("admin auth header not found");
  process.exit(1);
}
text = text.replace(needle, insert);

const newsBlock = `          if (newsIdFilter) {
            const { data: newsRow } = await userClient
              .from("club_news")
              .select("id")
              .eq("id", newsIdFilter)
              .maybeSingle();
            if (newsRow?.id) authorized = true;
          }`;

const newsPlusMembership = `${newsBlock}
          if (membershipIdFilter) {
            const { data: membershipRow } = await userClient
              .from("household_memberships")
              .select("id")
              .eq("id", membershipIdFilter)
              .maybeSingle();
            if (membershipRow?.id) authorized = true;
          }`;

if (!text.includes(newsBlock)) {
  console.error("newsId admin block not found");
  process.exit(1);
}
text = text.replace(newsBlock, newsPlusMembership);

const out = useCrlf ? text.replace(/\n/g, "\r\n") : text;
fs.writeFileSync(indexPath, out, "utf8");
console.log("Patched admin auth for membershipId in", indexPath);