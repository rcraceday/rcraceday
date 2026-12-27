import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.dirname(root);
const srcRoot = path.join(repoRoot, "scripts", "edge-functions-connect");
const sharedDir = path.join(srcRoot, "shared");
const outRoot = path.join(repoRoot, "supabase", "functions");

const functions = [
  "create-nomination-checkout",
  "create-membership-checkout",
  "stripe-connect-webhook",
  "create-connect-account-link",
  "get-connect-account-status",
  "finalize-nomination-pay-at-track",
  "finalize-membership-checkout",
];

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name);
    const dest = path.join(to, name);
  if (fs.statSync(src).isDirectory()) copyDir(src, dest);
    else fs.copyFileSync(src, dest);
  }
}

for (const name of functions) {
  const fnSrc = path.join(srcRoot, name);
  const fnDest = path.join(outRoot, name);
  fs.mkdirSync(fnDest, { recursive: true });
  const indexSrc = path.join(fnSrc, "index.ts");
  if (fs.existsSync(indexSrc)) {
    fs.copyFileSync(indexSrc, path.join(fnDest, "index.ts"));
  }
  copyDir(sharedDir, path.join(fnDest, "lib"));
}

console.log(`Synced ${functions.length} functions to supabase/functions/`);