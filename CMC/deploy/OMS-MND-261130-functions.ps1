# OMS-MND-261130 edge-function deploy / rollback, pinned to exact commits. Run ONLY after the owner's written approval.
# Usage (PowerShell, in C:\Users\DELL\iq-screening-test-paid):
#   .\CMC\deploy\OMS-MND-261130-functions.ps1 -Step backend     # step 3: university-challenge + exam-settings
#   .\CMC\deploy\OMS-MND-261130-functions.ps1 -Step payment     # step 4: exam-payment + exam-payment-webhook
#   .\CMC\deploy\OMS-MND-261130-functions.ps1 -Step admin       # step 5: commerce-admin
#   .\CMC\deploy\OMS-MND-261130-functions.ps1 -Step rollback    # all functions back to the live versions of 30 Nov
# The script refuses to run if the working tree has local changes, checks out the pinned commit (detached), deploys,
# and returns to the branch you were on. It never runs SQL and never touches the web alias.
param([Parameter(Mandatory=$true)][ValidateSet('backend','payment','admin','rollback')][string]$Step)
$ErrorActionPreference = 'Stop'
$REF = 'cbklbucvidcutshhmwjy'
$DEPLOY_COMMIT   = '26d5b6fa27cafd37ff623e8c3a24896e8214b336'  # feature/oms-mnd-261130-06-checkout (functions identical to dcef076)
$ROLLBACK_COMMIT = '3b68e5dcc18f05178c1b5ae12ac5542f9f2e287a'  # = live university-challenge v17, exam-payment v22, exam-payment-webhook v13
if (git status --porcelain) { throw 'Local changes found. Commit or stash them first; nothing was deployed.' }
$back = (git rev-parse --abbrev-ref HEAD).Trim()
git fetch origin feature/oms-mnd-261130-06-checkout fix/arabic-language | Out-Null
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
    'rollback' {
      Deploy $ROLLBACK_COMMIT 'exam-payment' $false; Deploy $ROLLBACK_COMMIT 'exam-payment-webhook' $true
      Deploy $ROLLBACK_COMMIT 'university-challenge' $false
      foreach ($fn in 'exam-settings','commerce-admin') { npx supabase functions delete $fn --project-ref $REF }
    }
  }
  Write-Host "Done: $Step. Tell Claude 'deployed $Step' so it can check the live versions." -ForegroundColor Green
} finally { git checkout --quiet $back }
