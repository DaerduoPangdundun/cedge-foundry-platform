[CmdletBinding()]
param(
  [ValidateSet("Install", "Status", "RunOnce", "Remove")]
  [string]$Action = "Status",
  [ValidateRange(1, 24)]
  [int]$IntervalHours = 6,
  [ValidateRange(1, 360)]
  [int]$WaitTimeoutMinutes = 180,
  [string]$TaskName = "FoundryPlatform-PostgresPitrBackup",
  [switch]$Wait
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
$runnerPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "run_foundry_platform_postgres_pitr_backup_scheduled.mjs"))
$preflightPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "check_foundry_platform_postgres_pitr_config.mjs"))
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

function Get-TaskEvidence {
  param([string]$Name)
  $task = Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
  if (-not $task) {
    return [ordered]@{
      checkedAt = (Get-Date).ToUniversalTime().ToString("o")
      taskName = $Name
      status = "absent"
      installed = $false
    }
  }
  $info = Get-ScheduledTaskInfo -TaskName $Name
  $taskAction = @($task.Actions)[0]
  $trigger = @($task.Triggers)[0]
  return [ordered]@{
    checkedAt = (Get-Date).ToUniversalTime().ToString("o")
    taskName = $Name
    status = "installed"
    installed = $true
    state = [string]$task.State
    enabled = [bool]$task.Settings.Enabled
    lastRunTime = if ($info.LastRunTime.Year -ge 2000) { $info.LastRunTime.ToUniversalTime().ToString("o") } else { $null }
    lastTaskResult = [int64]$info.LastTaskResult
    nextRunTime = if ($info.NextRunTime -gt [datetime]::MinValue) { $info.NextRunTime.ToUniversalTime().ToString("o") } else { $null }
    executable = [string]$taskAction.Execute
    arguments = [string]$taskAction.Arguments
    workingDirectory = [string]$taskAction.WorkingDirectory
    repetitionInterval = [string]$trigger.Repetition.Interval
    principal = [string]$task.Principal.UserId
    logonType = [string]$task.Principal.LogonType
    multipleInstances = [string]$task.Settings.MultipleInstances
    executionTimeLimit = [string]$task.Settings.ExecutionTimeLimit
    restartCount = [int]$task.Settings.RestartCount
    restartInterval = [string]$task.Settings.RestartInterval
  }
}

switch ($Action) {
  "Install" {
    if (-not (Test-Path -LiteralPath $runnerPath -PathType Leaf)) { throw "PITR backup scheduler does not exist: $runnerPath" }
    Push-Location $repoRoot
    try {
      & $nodePath $preflightPath --strict | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "PITR configuration preflight must pass before scheduler installation" }
    } finally { Pop-Location }
    $taskAction = New-ScheduledTaskAction `
      -Execute $nodePath `
      -Argument ('"{0}" --apply' -f $runnerPath) `
      -WorkingDirectory $repoRoot
    $trigger = New-ScheduledTaskTrigger `
      -Once `
      -At (Get-Date).AddMinutes(1) `
      -RepetitionInterval (New-TimeSpan -Hours $IntervalHours)
    $principal = New-ScheduledTaskPrincipal `
      -UserId $currentUser `
      -LogonType Interactive `
      -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet `
      -MultipleInstances IgnoreNew `
      -StartWhenAvailable `
      -ExecutionTimeLimit (New-TimeSpan -Minutes 180) `
      -RestartCount 3 `
      -RestartInterval (New-TimeSpan -Minutes 15) `
      -AllowStartIfOnBatteries `
      -DontStopIfGoingOnBatteries
    $definition = New-ScheduledTask `
      -Action $taskAction `
      -Trigger $trigger `
      -Principal $principal `
      -Settings $settings `
      -Description "Foundry PostgreSQL encrypted weekly full, daily differential, and incremental PITR backup policy"
    Register-ScheduledTask -TaskName $TaskName -InputObject $definition -Force | Out-Null
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "Status" {
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "RunOnce" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if (-not $task) { throw "Scheduled PITR backup task is not installed: $TaskName" }
    Start-ScheduledTask -TaskName $TaskName
    if ($Wait) {
      $deadline = (Get-Date).AddMinutes($WaitTimeoutMinutes)
      do {
        Start-Sleep -Seconds 1
        $task = Get-ScheduledTask -TaskName $TaskName
      } while ($task.State -eq "Running" -and (Get-Date) -lt $deadline)
      if ($task.State -eq "Running") { throw "Scheduled PITR backup did not finish within $WaitTimeoutMinutes minutes" }
    }
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "Remove" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
}
