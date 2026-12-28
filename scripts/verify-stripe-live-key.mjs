/**
 * Test whether STRIPE_LIVE_SECRET_KEY in scripts/stripe-live.local works with Stripe.
 * Does not print the key. Run: node scripts/verify-stripe-live-key.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const localFile = path.join(root, "scripts", "stripe-live.local");

function parseLocal() {
  if (!fs.existsSync(localFile)) {
    console.error("Missing scripts/stripe-live.local");
    process.exit(1);
  }
  const out = {};
  for (const line of fs.readFileSync(localFile, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (k && v) out[k] = v;
  }
  return out;
}

const cfg = parseLocal();
const key = cfg.STRIPE_LIVE_SECRET_KEY?.trim();
if (!key) {
  console.error("STRIPE_LIVE_SECRET_KEY not set in stripe-live.local");
  process.exit(1);
}

const prefix = key.slice(0, 8);
const len = key.length;
console.log(`Key in file: prefix ${prefix}… length ${len}`);

async function stripeGet(label, url, headers = {}) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${key}`, ...headers } });
  const body = await res.json().catch(() => ({}));
  const msg =
    body?.error?.message ||
    body?.message ||
    (typeof body?.error === "string" ? body.error : null) ||
    `HTTP ${res.status}`;
  return { ok: res.ok, label, msg, type: body?.error?.type };
}

const balance = await stripeGet("v1/balance", "https://api.stripe.com/v1/balance");
if (balance.ok) {
  console.log("Stripe v1/balance: OK");
} else {
  console.error(`Stripe v1/balance: ${balance.msg}`);
}

const v2Version =
  process.env.STRIPE_ACCOUNTS_V2_VERSION?.trim() || "2026-12-16.preview";
const v2probe = await stripeGet(
  "v2/core/accounts (list)",
  "https://api.stripe.com/v2/core/accounts?limit=1",
  {
    Accept: "application/json",
    "Stripe-Version": v2Version,
  }
);
if (v2probe.ok) {
  console.log("Stripe Accounts v2: OK (Connect platform key works).");
} else {
  console.error(`Stripe Accounts v2: ${v2probe.msg}`);
}

if (balance.ok && v2probe.ok) {
  process.exit(0);
}
process.exit(1);