# Consolidated DEV package (30 Nov 2026) edge-function deploy / rollback, pinned. Run ONLY after the owner's written approval of each step.
# Replaces OMS-MND-261130-functions.ps1 for this package (that script is kept unchanged): same steps, plus corporate-q2c, and the
# payment functions now include OMS-MND-261130-34 (Arabic PDF fix for newer Deno). Functions are identical to the tested commit.
# Usage (PowerShell, in C:\Users\DELL\iq-screening-test-paid):
#   .\CMC\deploy\OMS-DEV-PACKAGE-261130-functions.ps1 -Step backend    # university-challenge + exam-settings
#   .\CMC\deploy\OMS-DEV-PACKAGE-261130-functions.ps1 -Step payment    # exam-payment + exam-payment-webhook (with -34)
#   .\CMC\deploy\OMS-DEV-PACKAGE-261130-functions.ps1 -Step admin      # commerce-admin
#   .\CMC\deploy\OMS-DEV-PACKAGE-261130-functions.ps1 -Step q2c        # corporate-q2c (quotation to cash, 083, 095, 098)
#   .\CMC\deploy\OMS-DEV-PACKAGE-261130-functions.ps1 -Step rollback   # everything back to the live versions of 30 Nov
# Refuses to run with local changes, checks out the pinned commit (detached), deploys, returns to your branch. Never runs SQL.
param([Parameter(Mandatory=$true)][ValidateSet('backend','payment','admin','q2c','rollback')][string]$Step)
$ErrorActionPreference = 'Stop'
$REF = 'cbklbucvidcutshhmwjy'
$DEPLOY_COMMIT   = 'a20b56416f3a55871bec30f808a8c5734b31c756'  # feature/oms-dev-package-261130 (regression 19/19 PASS)
$ROLLBACK_COMMIT = '3b68e5dcc18f05178c1b5ae12ac5542f9f2e287a'  # = live university-challenge v17, exam-payment v22, exam-payment-webhook v13
if (git status --porcelain) { throw 'Local changes found. Commit or stash them first; nothing was deployed.' }
$back = (git rev-parse --abbrev-ref HEAD).Trim()
git fetch origin feature/oms-dev-package-261130 fix/arabic-language | Out-Null
function Deploy($commit, $fn, $noJwt) {
  git checkout --quiet $commit
  if ((git rev-parse HEAD).Trim() -ne $commit) { throw "Checkout of $commit failed" }
  $a = @('supabase','functions','deploy',$fn,'--project-ref',$REF); if ($noJwt) { $a += '--no-verify-jwt' }
  Write-Host "Deploying $fn from $commit" -ForegroundColor Cyan
  npx @a; if ($LASTEXITCODE -ne 0) { throw "$fn deploy failed (exit $LASTEXITCODE)" }
}
try {
  switch ($Step) {
    'backend'  { Deploy $DEPLOY_COMMIT 'university-challenge' $false; Deploy $DEPLOY_COMMIT 'exam-settings' $true }
    'payment'  { Deploy $DEPLOY_COMMIT 'exam-payment' $false; Deploy $DEPLOY_COMMIT 'exam-payment-webhook' $true }
    'admin'    { Deploy $DEPLOY_COMMIT 'commerce-admin' $true }
    'q2c'      { Deploy $DEPLOY_COMMIT 'corporate-q2c' $true }
    'rollback' {
      Deploy $ROLLBACK_COMMIT 'exam-payment' $false; Deploy $ROLLBACK_COMMIT 'exam-payment-webhook' $true
      Deploy $ROLLBACK_COMMIT 'university-challenge' $false
      foreach ($fn in 'corporate-q2c','exam-settings','commerce-admin') { npx supabase functions delete $fn --project-ref $REF }
    }
  }
  Write-Host "Done: $Step. Tell Claude 'deployed $Step' so it can check the live versions." -ForegroundColor Green
} finally { git checkout --quiet $back }
