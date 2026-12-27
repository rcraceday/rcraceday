/**
 * Expire jmolle77@gmail.com for renew/notification testing (service role required).
 *   node scripts/expire-test-membership-jmolle77.mjs
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

function loadEnvFile(filename) {
  try {
    let raw = readFileSync(resolve(root, filename), "utf8");
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const m = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      const key = m[1];
      let val = m[2].trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] == null || process.env[key] === "") process.env[key] = val;
    }
  } catch {
    /* no .env */
  }
}

loadEnvFile(".env");

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

if (!url || !key) {
  console.error(
    "Need VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (in .env or shell)."
  );
  process.exit(1);
}

const EMAIL = "jmolle77@gmail.com";
const supabase = createClient(url, key);

const yesterday = new Date();
yesterday.setDate(yesterday.getDate() - 1);
const endDate = yesterday.toISOString().slice(0, 10);

const { data: before, error: readErr } = await supabase
  .from("household_memberships")
  .select("id, email, status, start_date, end_date, user_id")
  .ilike("email", EMAIL);

if (readErr) {
  console.error(readErr);
  process.exit(1);
}
if (!before?.length) {
  console.error("No household_memberships row for", EMAIL);
  process.exit(1);
}

console.log("Before:", before);

const { data: updated, error } = await supabase
  .from("household_memberships")
  .update({
    end_date: endDate,
    status: "active",
    membership_renewal_notified: {},
  })
  .ilike("email", EMAIL)
  .select("id, email, status, start_date, end_date, user_id");

if (error) {
  console.error(error);
  process.exit(1);
}

console.log("After (expired for testing, renew still allowed):", updated);