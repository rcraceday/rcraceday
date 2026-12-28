# Set Stripe LIVE secrets on the linked Supabase project (RCRaceday).
# Run from repo root. Keys via scripts/stripe-live.local or env vars:
#   STRIPE_LIVE_SECRET_KEY, STRIPE_LIVE_WEBHOOK_SECRET
# Optional: STRIPE_LIVE_SITE_URL (default https://rcraceday.com)

$ErrorActionPreference = "Stop"

function Get-TrimmedEnv([string]$Name) {
  $v = [Environment]::GetEnvironmentVariable($Name, "Process")
  if ([string]::IsNullOrWhiteSpace($v)) {
    return $null
  }
  return $v.Trim()
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$localFile = Join-Path $repoRoot "scripts\stripe-live.local"
if (Test-Path $localFile) {
  Write-Host "Loading secrets from scripts/stripe-live.local (overrides shell env for stripe-live vars)."
  Get-Content $localFile | ForEach-Object {
    if ($_ -match "^\s*#" -or $_ -notmatch "=") {
      return
    }
    $name, $value = $_ -split "=", 2
    $name = $name.Trim()
    $value = $value.Trim().Trim('"').Trim("'")
    if (-not $name -or -not $value) {
      return
    }
  if ($name -eq "STRIPE_LIVE_SECRET_KEY" -or $name -eq "STRIPE_LIVE_WEBHOOK_SECRET" -or $name -eq "STRIPE_LIVE_SITE_URL") {
      Set-Item -Path "Env:$name" -Value $value
    }
  }
} else {
  Write-Host "No scripts/stripe-live.local found; using environment variables only."
}

$sk = Get-TrimmedEnv "STRIPE_LIVE_SECRET_KEY"
$wh = Get-TrimmedEnv "STRIPE_LIVE_WEBHOOK_SECRET"
$site = Get-TrimmedEnv "STRIPE_LIVE_SITE_URL"
if ([string]::IsNullOrWhiteSpace($site)) {
  $site = "https://rcraceday.com"
}

$liveKeyOk = $sk -and ($sk.StartsWith("sk_live_") -or $sk.StartsWith("rk_live_"))
if (-not $liveKeyOk) {
  Write-Error @"
STRIPE_LIVE_SECRET_KEY is missing or not a live key (sk_live_... or rk_live_...).
Create scripts/stripe-live.local with two lines, or run:
  `$env:STRIPE_LIVE_SECRET_KEY = 'rk_live_...'
  `$env:STRIPE_LIVE_WEBHOOK_SECRET = 'whsec_...'
"@
}
if (-not $wh -or -not $wh.StartsWith("whsec_")) {
  Write-Error "STRIPE_LIVE_WEBHOOK_SECRET is missing or invalid (must start with whsec_)."
}

Write-Host "Setting SITE_URL, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET on linked Supabase project..."
supabase secrets set "SITE_URL=$site" "STRIPE_SECRET_KEY=$sk" "STRIPE_WEBHOOK_SECRET=$wh"
Write-Host "Done."
Write-Host ""
Write-Host "Verify the key in stripe-live.local (node scripts/verify-stripe-live-key.mjs), then retry Connect/checkout."
Write-Host "If the app still reports an expired key, wait 1-2 minutes or redeploy one Connect function to refresh env."