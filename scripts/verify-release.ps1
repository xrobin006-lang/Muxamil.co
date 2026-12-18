$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  Write-Host "[1/8] Resolving dependencies from package.json and generating package-lock.json." -ForegroundColor Cyan
  npm install --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm install failed ($LASTEXITCODE). Check registry/network output above." }

  Write-Host "[2/8] Verifying a clean reproducible install with npm ci." -ForegroundColor Cyan
  npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed ($LASTEXITCODE); manifest/lockfile compatibility is not verified." }

  Write-Host "[3/8] Validating both Prisma schemas (no live DB connection is made)." -ForegroundColor Cyan
  # `prisma validate` requires datasource variables to exist, but it does not
  # connect to either database. Supply local-only placeholders only when the
  # operator has not already set the variables, then restore the process env.
  $validationEnvNames = @('DATABASE_URL', 'WORK_GUIDELINE_DATABASE_URL', 'WORK_GUIDELINE_DIRECT_URL')
  $originalValidationEnv = @{}
  foreach ($name in $validationEnvNames) {
    $originalValidationEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
  }
  try {
    if ([string]::IsNullOrWhiteSpace($env:DATABASE_URL)) {
      $env:DATABASE_URL = 'file:./dev.db'
    }
    if ([string]::IsNullOrWhiteSpace($env:WORK_GUIDELINE_DATABASE_URL)) {
      $env:WORK_GUIDELINE_DATABASE_URL = 'postgresql://postgres:local-validation-only@127.0.0.1:5432/muxamil_validation?schema=public'
    }
    if ([string]::IsNullOrWhiteSpace($env:WORK_GUIDELINE_DIRECT_URL)) {
      $env:WORK_GUIDELINE_DIRECT_URL = 'postgresql://postgres:local-validation-only@127.0.0.1:5432/muxamil_validation?schema=public'
    }
    npm run db:validate
    if ($LASTEXITCODE -ne 0) { throw "Prisma validation failed ($LASTEXITCODE)." }
  } finally {
    foreach ($name in $validationEnvNames) {
      $oldValue = $originalValidationEnv[$name]
      if ($null -eq $oldValue) {
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
      } else {
        [Environment]::SetEnvironmentVariable($name, $oldValue, 'Process')
      }
    }
  }

  Write-Host "[4/8] Full dependency audit." -ForegroundColor Cyan
  npm audit
  $fullAuditExit = $LASTEXITCODE

  Write-Host "[5/8] Production dependency audit." -ForegroundColor Cyan
  npm audit --omit=dev
  $prodAuditExit = $LASTEXITCODE

  Write-Host "[6/8] ESLint." -ForegroundColor Cyan
  npm run lint
  $lintExit = $LASTEXITCODE

  Write-Host "[7/8] Production build." -ForegroundColor Cyan
  npm run build
  $buildExit = $LASTEXITCODE

  Write-Host "[8/8] Realtime sidecar dependency audit (Bun required)." -ForegroundColor Cyan
  $sidecar = Join-Path $root 'mini-services/realtime-service'
  Push-Location $sidecar
  try {
    bun install
    if ($LASTEXITCODE -ne 0) { throw "bun install failed ($LASTEXITCODE)." }
    bun audit
    $sidecarAuditExit = $LASTEXITCODE
    bun audit --prod
    $sidecarProdAuditExit = $LASTEXITCODE
  } finally { Pop-Location }

  Write-Host "`n===== RELEASE VERIFICATION SUMMARY =====" -ForegroundColor Cyan
  [pscustomobject]@{
    FullNpmAudit = if ($fullAuditExit -eq 0) { 'PASS' } else { "FAIL ($fullAuditExit)" }
    ProductionNpmAudit = if ($prodAuditExit -eq 0) { 'PASS' } else { "FAIL ($prodAuditExit)" }
    ESLint = if ($lintExit -eq 0) { 'PASS' } else { "FAIL ($lintExit)" }
    ProductionBuild = if ($buildExit -eq 0) { 'PASS' } else { "FAIL ($buildExit)" }
    RealtimeAudit = if ($sidecarAuditExit -eq 0) { 'PASS' } else { "FAIL ($sidecarAuditExit)" }
    RealtimeProductionAudit = if ($sidecarProdAuditExit -eq 0) { 'PASS' } else { "FAIL ($sidecarProdAuditExit)" }
  } | Format-List

  if (@($fullAuditExit,$prodAuditExit,$lintExit,$buildExit,$sidecarAuditExit,$sidecarProdAuditExit) | Where-Object { $_ -ne 0 } | Measure-Object | Select-Object -ExpandProperty Count) {
    throw 'One or more release gates failed. Do not deploy; review the output above.'
  }
  Write-Host 'All scripted release gates passed. Browser, live DB and provider verification are still required.' -ForegroundColor Green
} finally { Pop-Location }
