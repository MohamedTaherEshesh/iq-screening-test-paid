# OMSAZE quotation-to-cash: create the scheduler secret (and optionally the ERP signing secret) WITHOUT showing it.
# Run by the owner only, from C:\Users\DELL\iq-screening-test-paid, after approval of OMS-MND-261130-33 (DEV).
#   powershell -ExecutionPolicy Bypass -File CMC\deploy\OMS-Q2C-secrets.ps1            # cron secret only
#   powershell -ExecutionPolicy Bypass -File CMC\deploy\OMS-Q2C-secrets.ps1 -WithErp    # also Q2C_ERP_SECRET for a webhook ERP
# What it does:
#   1. makes a random 48-byte secret (never printed, never written to the repository)
#   2. stores it as edge-function secret Q2C_CRON_SECRET (temporary env file, deleted straight after)
#   3. puts the same value on the clipboard for ONE paste into Supabase Dashboard > Integrations > Vault (older dashboards: Project Settings > Vault) > Add new secret,
#      name: q2c_cron_secret ; then clears the clipboard when you press Enter
# Nothing here touches the database or deploys code.
param([switch]$WithErp)
$ErrorActionPreference = 'Stop'
$ref = 'cbklbucvidcutshhmwjy'
function New-Secret { $b = New-Object byte[] 48; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ([Convert]::ToBase64String($b)).TrimEnd('=').Replace('+','-').Replace('/','_') }

$cron = New-Secret
$lines = @("Q2C_CRON_SECRET=$cron")
if ($WithErp) { $erp = New-Secret; $lines += "Q2C_ERP_SECRET=$erp" }
$tmp = Join-Path $env:TEMP ("q2c-" + [guid]::NewGuid().ToString('N') + '.env')
try {
  Set-Content -Path $tmp -Value $lines -Encoding ascii
  npx supabase secrets set --env-file $tmp --project-ref $ref | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'supabase secrets set failed' }
} finally { if (Test-Path $tmp) { Remove-Item $tmp -Force } }
Write-Host 'Edge-function secret Q2C_CRON_SECRET set.' -ForegroundColor Green
if ($WithErp) {
  Set-Clipboard -Value $erp
  Write-Host 'Q2C_ERP_SECRET set. Its value is now on the clipboard: give it to your ERP team through a private channel (never email/chat in clear).'
  Read-Host 'Press Enter when done (the clipboard will be cleared)' | Out-Null
  Set-Clipboard -Value ' '
}
Set-Clipboard -Value $cron
Write-Host ''
Write-Host 'Now: Supabase Dashboard > Integrations > Vault (or Project Settings > Vault) > Add new secret'
Write-Host '     Name: q2c_cron_secret     Secret: paste (Ctrl+V)     Save'
Read-Host 'Press Enter after saving (the clipboard will be cleared)' | Out-Null
Set-Clipboard -Value ' '
$cron = $null; $erp = $null
Write-Host 'Done. Tell Claude "Q2C secrets set". Claude can then check that the names exist (never the values).' -ForegroundColor Green
