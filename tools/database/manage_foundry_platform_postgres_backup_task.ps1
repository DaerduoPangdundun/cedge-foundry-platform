[CmdletBinding()]
param(
  [ValidateSet("Install", "Status", "RunOnce", "Remove")]
  [string]$Action = "Status",
  [ValidateRange(1, 168)]
  [int]$IntervalHours = 12,
  [ValidateRange(1, 180)]
  [int]$WaitTimeoutMinutes = 90,
  [string]$TaskName = "FoundryPlatform-PostgresBackupCycle",
  [switch]$Wait
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
$runnerPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "run_foundry_platform_postgres_backup_cycle_scheduled.mjs"))
$taskRunnerPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "run_foundry_platform_postgres_backup_task.ps1"))
$powershellPath = (Get-Command powershell.exe -ErrorAction Stop).Source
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
    if (-not (Test-Path -LiteralPath $runnerPath -PathType Leaf)) { throw "Backup cycle runner does not exist: $runnerPath" }
    if (-not (Test-Path -LiteralPath $taskRunnerPath -PathType Leaf)) { throw "Backup task host does not exist: $taskRunnerPath" }
    $taskAction = New-ScheduledTaskAction `
      -Execute $powershellPath `
      -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}"' -f $taskRunnerPath) `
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
      -ExecutionTimeLimit (New-TimeSpan -Minutes 90) `
      -RestartCount 3 `
      -RestartInterval (New-TimeSpan -Minutes 15) `
      -AllowStartIfOnBatteries `
      -DontStopIfGoingOnBatteries `
      -DontStopOnIdleEnd
    $definition = New-ScheduledTask `
      -Action $taskAction `
      -Trigger $trigger `
      -Principal $principal `
      -Settings $settings `
      -Description "Foundry PostgreSQL encrypted backup, isolated restore verification, and verified retention cycle"
    Register-ScheduledTask -TaskName $TaskName -InputObject $definition -Force | Out-Null
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "Status" {
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "RunOnce" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if (-not $task) { throw "Scheduled task is not installed: $TaskName" }
    $previousInfo = Get-ScheduledTaskInfo -TaskName $TaskName
    Start-ScheduledTask -TaskName $TaskName
    if ($Wait) {
      $deadline = (Get-Date).AddMinutes($WaitTimeoutMinutes)
      $started = $false
      do {
        Start-Sleep -Seconds 1
        $task = Get-ScheduledTask -TaskName $TaskName
        $info = Get-ScheduledTaskInfo -TaskName $TaskName
        $started = $task.State -eq "Running" -or $info.LastRunTime -gt $previousInfo.LastRunTime
      } while ((-not $started -or $task.State -eq "Running") -and (Get-Date) -lt $deadline)
      if (-not $started) { throw "Scheduled task did not start within $WaitTimeoutMinutes minutes" }
      if ($task.State -eq "Running") { throw "Scheduled task did not finish within $WaitTimeoutMinutes minutes" }
    }
    $evidence = Get-TaskEvidence -Name $TaskName
    $evidence | ConvertTo-Json -Depth 6
    if ($Wait -and $evidence.lastTaskResult -ne 0) {
      throw "Scheduled backup task failed with result $($evidence.lastTaskResult)"
    }
  }
  "Remove" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
}
