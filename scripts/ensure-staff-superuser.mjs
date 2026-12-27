/**
 * One-time: create/update RCRaceday staff superuser (info@rcraceday.com).
 *
 * Does not read passwords from disk. Set env vars, then run:
 *
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<service-role-jwt>"
 *   $env:STAFF_INITIAL_PASSWORD="<temporary-password>"
 *   node scripts/ensure-staff-superuser.mjs
 *
 * Service role: Supabase Dashboard → Project Settings → API → service_role (secret).
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const STAFF_EMAIL = "info@rcraceday.com";

function profileRoleError(status, body) {
  if (String(body).includes("profiles_role_check")) {
    return (
      `Profile update failed (${status}): profiles.role must allow 'superuser'. ` +
      "Run scripts/add-profiles-role-superuser.sql in the Supabase SQL editor, then re-run this script."
    );
  }
  return `Profile update failed: ${status} ${body}`;
}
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
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {
    /* optional */
  }
}

function loadEnv() {
  loadEnvFile(".env");
  loadEnvFile(".env.local");
}

loadEnv();

const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(
  /\/$/,
  ""
);
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const password = process.env.STAFF_INITIAL_PASSWORD;

if (!url) {
  console.error(
    `Missing Supabase URL. Add VITE_SUPABASE_URL to ${resolve(root, ".env")} or set SUPABASE_URL in the shell.`
  );
  process.exit(1);
}
if (!serviceKey) {
  console.error(
    "Missing SUPABASE_SERVICE_ROLE_KEY.\n" +
      "  Supabase Dashboard → Project Settings → API → service_role (secret).\n" +
      `  Add to ${resolve(root, ".env")} (no VITE_ prefix), or:\n` +
      '  $env:SUPABASE_SERVICE_ROLE_KEY = "<paste key>"'
  );
  process.exit(1);
}
if (!password) {
  console.error("Missing STAFF_INITIAL_PASSWORD (pass on the command line, do not commit).");
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${serviceKey}`,
  apikey: serviceKey,
  "Content-Type": "application/json",
};

async function findUserByEmail(email) {
  let page = 1;
  const perPage = 200;
  while (page <= 20) {
    const res = await fetch(
      `${url}/auth/v1/admin/users?page=${page}&per_page=${perPage}`,
      { headers }
    );
    if (!res.ok) {
      throw new Error(`List users failed: ${res.status} ${await res.text()}`);
    }
    const body = await res.json();
    const users = body.users || body;
    const match = users.find(
      (u) => String(u.email || "").toLowerCase() === email.toLowerCase()
    );
    if (match) return match;
    if (!users.length || users.length < perPage) break;
    page += 1;
  }
  return null;
}

async function createUser(email, pw) {
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      email,
      password: pw,
      email_confirm: true,
      user_metadata: { display_name: "RCRaceday Staff" },
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Create user failed: ${res.status} ${text}`);
  }
  return JSON.parse(text);
}

async function updatePassword(userId, pw) {
  const res = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ password: pw, email_confirm: true }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Update user failed: ${res.status} ${text}`);
  }
  return JSON.parse(text);
}

async function upsertSuperuserProfile(userId, email) {
  const res = await fetch(`${url}/rest/v1/profiles`, {
    method: "POST",
    headers: {
      ...headers,
      Prefer: "resolution=merge-duplicates,return=representation",
    },
    body: JSON.stringify({
      id: userId,
      email,
      role: "superuser",
    }),
  });
  const text = await res.text();
  if (!res.ok && res.status !== 409) {
    const patch = await fetch(
      `${url}/rest/v1/profiles?id=eq.${userId}`,
      {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ role: "superuser", email }),
      }
    );
    const patchText = await patch.text();
    if (!patch.ok) {
      throw new Error(profileRoleError(patch.status, patchText || text));
    }
    return JSON.parse(patchText);
  }
  if (res.ok) return JSON.parse(text);

  const patch = await fetch(`${url}/rest/v1/profiles?id=eq.${userId}`, {
    method: "PATCH",
    headers: { ...headers, Prefer: "return=representation" },
    body: JSON.stringify({ role: "superuser" }),
  });
  if (!patch.ok) {
    const patchText = await patch.text();
    throw new Error(profileRoleError(patch.status, patchText));
  }
  return JSON.parse(await patch.text());
}

async function main() {
  let user = await findUserByEmail(STAFF_EMAIL);
  if (!user) {
    console.log(`Creating auth user ${STAFF_EMAIL}…`);
    user = await createUser(STAFF_EMAIL, password);
  } else {
    console.log(`Updating password for existing user ${user.id}…`);
    user = await updatePassword(user.id, password);
  }

  console.log("Setting profiles.role = superuser…");
  await upsertSuperuserProfile(user.id, STAFF_EMAIL);

  console.log("Done.");
  console.log(`User id: ${user.id}`);
  console.log("Log in at / with this email. Club Admin still requires each club to enable System → support access.");
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});