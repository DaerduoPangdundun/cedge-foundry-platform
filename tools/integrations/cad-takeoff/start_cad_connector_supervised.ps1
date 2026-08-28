# Supervised launcher for the open-source CAD takeoff connector service.
#
# Keeps the connector service alive across crashes: a run that ever reported
# healthy resets the failure budget, while consecutive never-healthy exits back
# off exponentially and give up after 5 attempts so a broken configuration does
# not turn into a restart storm. Logs land in logs/cad-takeoff-connector.*.log.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File tools/integrations/cad-takeoff/start_cad_connector_supervised.ps1
#   powershell ... start_cad_connector_supervised.ps1 -Port 62240
param([int]$Port = 62239)
$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path
$runtimeRoot = Join-Path $repoRoot ".codex-runtime\cad-takeoff"
$dotenv = Join-Path $repoRoot ".env"
if (Test-Path -LiteralPath $dotenv) {
  foreach ($line in Get-Content -LiteralPath $dotenv -Encoding UTF8) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith("#") -or -not $trimmed.Contains("=")) { continue }
    $name, $value = $trimmed.Split("=", 2)
    if ($name.Trim() -match "^(PLATFORM_)?CAD_CONNECTOR_") {
      Set-Item -Path "Env:$($name.Trim())" -Value $value.Trim()
    }
  }
}
if (-not $env:CAD_CONNECTOR_SOURCE_ROOT) { throw "CAD_CONNECTOR_SOURCE_ROOT is not configured in .env" }
$env:CAD_CONNECTOR_SOURCE_ROOT = (Resolve-Path -LiteralPath $env:CAD_CONNECTOR_SOURCE_ROOT).Path
if (-not $env:CAD_CONNECTOR_ARTIFACT_ROOT) { $env:CAD_CONNECTOR_ARTIFACT_ROOT = Join-Path $runtimeRoot "artifacts" }
if (-not $env:CAD_CONNECTOR_PYTHON_PATH) { $env:CAD_CONNECTOR_PYTHON_PATH = Join-Path $runtimeRoot "python\Scripts\python.exe" }
if (-not $env:CAD_CONNECTOR_DWGREAD_PATH) { $env:CAD_CONNECTOR_DWGREAD_PATH = Join-Path $runtimeRoot "libredwg-0.14.8578-win64\dwgread.exe" }
$env:CAD_CONNECTOR_BRIDGE_PATH = Join-Path $repoRoot "apps\connectors\python\cad_bridge\bridge.py"
$env:CAD_CONNECTOR_SERVICE_HOST = "127.0.0.1"
$env:CAD_CONNECTOR_SERVICE_PORT = [string]$Port

$logDir = Join-Path $repoRoot "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$outLog = Join-Path $logDir "cad-takeoff-connector.out.log"
$errLog = Join-Path $logDir "cad-takeoff-connector.err.log"

$healthUrl = "http://127.0.0.1:$Port/health"
$backoffSeconds = 2
$consecutiveFailures = 0
Write-Output "supervisor: watching the CAD connector service on port $Port (Ctrl+C stops both)"
while ($true) {
  $everHealthy = $false
  $process = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "npm --prefix apps/connectors run dev:cad-takeoff" `
    -WorkingDirectory $repoRoot -WindowStyle Hidden `
    -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
  Write-Output ("supervisor: started pid={0} at {1}" -f $process.Id, (Get-Date -Format o))
  while (-not $process.HasExited) {
    Start-Sleep -Seconds 5
    try {
      $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
      if ($health.status -eq "ready") { $everHealthy = $true }
    } catch { }
  }
  if ($everHealthy) {
    $consecutiveFailures = 0
    $backoffSeconds = 2
  } else {
    $consecutiveFailures += 1
  }
  if ($consecutiveFailures -ge 5) {
    throw "CAD connector service exited without ever becoming healthy $consecutiveFailures times in a row; giving up. See $errLog"
  }
  Write-Output ("supervisor: pid={0} exited (code={1}); restarting in {2}s (consecutiveFailures={3})" -f $process.Id, $process.ExitCode, $backoffSeconds, $consecutiveFailures)
  Start-Sleep -Seconds $backoffSeconds
  $backoffSeconds = [Math]::Min(60, $backoffSeconds * 2)
}
