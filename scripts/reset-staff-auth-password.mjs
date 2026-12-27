/**
 * Reset password for info@rcraceday.com (auth only). Profile role unchanged.
 *
 *   $env:SUPABASE_SERVICE_ROLE_KEY = "..."
 *   $env:STAFF_INITIAL_PASSWORD = "new-password"
 *   node scripts/reset-staff-auth-password.mjs
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const STAFF_EMAIL = "info@rcraceday.com";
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
      let val = m[2].trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
  } catch {
    /* ignore */
  }
}

loadEnvFile(".env");
loadEnvFile(".env.local");

const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(
  /\/$/,
  ""
);
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const password = process.env.STAFF_INITIAL_PASSWORD;

if (!url || !serviceKey) {
  console.error("Need VITE_SUPABASE_URL in .env and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (!password || password.length < 6) {
  console.error("Set STAFF_INITIAL_PASSWORD (min 6 characters) in the shell.");
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${serviceKey}`,
  apikey: serviceKey,
  "Content-Type": "application/json",
};

async function findUser() {
  let page = 1;
  while (page <= 20) {
    const res = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=200`, {
      headers,
    });
    const body = await res.json();
    const users = body.users || body;
    const match = users.find(
      (u) => String(u.email || "").toLowerCase() === STAFF_EMAIL
    );
    if (match) return match;
    if (!users?.length || users.length < 200) break;
    page += 1;
  }
  return null;
}

async function main() {
  console.log("Project:", url);
  const user = await findUser();
  if (!user) {
    console.error(`No auth user for ${STAFF_EMAIL}. Run ensure-staff-superuser.mjs first.`);
    process.exit(1);
  }
  console.log("User id:", user.id);
  console.log("email_confirmed_at:", user.email_confirmed_at || "(set on update)");

  const res = await fetch(`${url}/auth/v1/admin/users/${user.id}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      password,
      email_confirm: true,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error("Update failed:", res.status, text);
    process.exit(1);
  }
  console.log("Password updated. Sign in at / with", STAFF_EMAIL);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});