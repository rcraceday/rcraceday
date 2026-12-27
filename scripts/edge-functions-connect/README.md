# Stripe Connect edge functions

Run from repo root before deploy:

```bash
node scripts/sync-edge-functions-connect.mjs
```

Then deploy functions listed in `DEVELOPMENT.md` (Stripe Connect payments section).

Edit sources here under `shared/` and per-function `index.ts` files; the sync script copies them into `supabase/functions/<name>/lib/`.