/**
 * Probe which Stripe permission is missing for Connect onboarding (live key in stripe-live.local).
 * Run: node scripts/verify-stripe-connect-permissions.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const localFile = path.join(root, "scripts", "stripe-live.local");
const v2Version =
  process.env.STRIPE_ACCOUNTS_V2_VERSION?.trim() || "2026-12-16.preview";

function loadKey() {
  const text = fs.readFileSync(localFile, "utf8");
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("STRIPE_LIVE_SECRET_KEY=")) {
      return line.slice("STRIPE_LIVE_SECRET_KEY=".length).trim();
    }
  }
  throw new Error("STRIPE_LIVE_SECRET_KEY missing in stripe-live.local");
}

async function probe(label, url, init = {}) {
  const key = loadKey();
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      ...init.headers,
    },
  });
  const body = await res.json().catch(() => ({}));
  const msg =
    body?.error?.message || body?.message || (Array.isArray(body?.errors) && body.errors[0]?.message) || `HTTP ${res.status}`;
  const ok = res.ok;
  console.log(`${ok ? "OK" : "FAIL"} [${res.status}] ${label}`);
  if (!ok) console.log(`      → ${msg}`);
  return { ok, accountId: body?.id };
}

const minimalV2 = {
  dashboard: "express",
  identity: { country: "au" },
  defaults: {
    responsibilities: {
      fees_collector: "stripe",
      losses_collector: "stripe",
    },
  },
  configuration: {
    merchant: { capabilities: { card_payments: { requested: true } } },
  },
};

let accountId = null;
const created = await probe(
  "Accounts v2 create (needs Merchant Write)",
  "https://api.stripe.com/v2/core/accounts",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Stripe-Version": v2Version,
    },
    body: JSON.stringify(minimalV2),
  }
);
if (created.ok && created.accountId) accountId = created.accountId;

if (accountId) {
  await probe(
    "Accounts v2 update (needs Merchant Write)",
    `https://api.stripe.com/v2/core/accounts/${encodeURIComponent(accountId)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Version": v2Version,
      },
      body: JSON.stringify({
        defaults: { profile: { business_url: "https://rcraceday.com" } },
      }),
    }
  );

  await probe(
    "Account link (needs Account links Write)",
    "https://api.stripe.com/v1/account_links",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        account: accountId,
        refresh_url: "https://rcraceday.com",
        return_url: "https://rcraceday.com",
        type: "account_onboarding",
      }),
    }
  );

  await probe(
    "Account retrieve v1 (needs Accounts Read)",
    `https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}`
  );

  console.log(`\nCreated test connected account ${accountId} — close in Stripe Dashboard if you do not need it.`);
}