# Loads the SYNTHETIC 40-location demo scenario into the hosted site (plan, 28 made-up reports, AI claim proposals,
# reviewer confirmation). Run it yourself from the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\load-hosted.ps1
# It reads the demo password from the git-ignored .env.demo and the public web key from apps\web\.env.production,
# and uses your gcloud application-default login for the admin steps. Nothing secret is printed.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
function Read-EnvFile($path) {
  $vals = @{}
  foreach ($line in Get-Content $path) {
    if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*)$') { $vals[$Matches[1]] = $Matches[2].Trim().Trim('"') }
  }
  return $vals
}
$demo = Read-EnvFile ".env.demo"
$web = Read-EnvFile "apps\web\.env.production"
$env:DEMO_PASSWORD = $demo["DEMO_PASSWORD"]
$env:WEB_API_KEY = $web["VITE_FIREBASE_API_KEY"]
$env:CONFIRM_SYNTHETIC_DEMO = "yes"
$env:GOOGLE_CLOUD_PROJECT = $web["VITE_FIREBASE_PROJECT_ID"]
Remove-Item Env:FIRESTORE_EMULATOR_HOST, Env:FIREBASE_AUTH_EMULATOR_HOST -ErrorAction SilentlyContinue
if (-not $env:DEMO_PASSWORD -or -not $env:WEB_API_KEY) { throw "Missing DEMO_PASSWORD in .env.demo or VITE_FIREBASE_API_KEY in apps\web\.env.production" }
Write-Host "Loading synthetic demo data into $($web['VITE_FIREBASE_PROJECT_ID']) (takes 2-4 minutes; the AI provider set on the site reads each report)..."
node --use-system-ca scripts/load-scenario.mjs --hosted --password --project $web["VITE_FIREBASE_PROJECT_ID"]
