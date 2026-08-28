[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
$runnerPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "run_foundry_platform_postgres_backup_cycle_scheduled.mjs"))
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source

if (-not (Test-Path -LiteralPath $runnerPath -PathType Leaf)) {
  throw "Backup cycle runner does not exist: $runnerPath"
}

Set-Location -LiteralPath $repoRoot
& $nodePath $runnerPath
$runnerExitCode = $LASTEXITCODE
if ($null -eq $runnerExitCode) { $runnerExitCode = 1 }
exit $runnerExitCode
