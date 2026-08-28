[CmdletBinding()]
param(
  [ValidateSet("Install", "Status", "RunOnce", "Remove")]
  [string]$Action = "Status",
  [ValidateRange(5, 1440)]
  [int]$IntervalMinutes = 15,
  [ValidateRange(1, 60)]
  [int]$WaitTimeoutMinutes = 15,
  [string]$TaskName = "FoundryPlatform-DbScaleSnapshot",
  [switch]$Wait
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
$runnerPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "run_foundry_platform_db_scale_snapshot_scheduled.mjs"))
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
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
    if (-not (Test-Path -LiteralPath $runnerPath -PathType Leaf)) {
      throw "Scheduled snapshot runner does not exist: $runnerPath"
    }
    $quotedNodePath = "'" + $nodePath.Replace("'", "''") + "'"
    $quotedRunnerPath = "'" + $runnerPath.Replace("'", "''") + "'"
    $runnerCommand = "& $quotedNodePath $quotedRunnerPath --strict; exit `$LASTEXITCODE"
    $encodedRunnerCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($runnerCommand))
    $taskAction = New-ScheduledTaskAction `
      -Execute $powershellPath `
      -Argument ("-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand {0}" -f $encodedRunnerCommand) `
      -WorkingDirectory $repoRoot
    $trigger = New-ScheduledTaskTrigger `
      -Once `
      -At (Get-Date).AddMinutes(1) `
      -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
    $principal = New-ScheduledTaskPrincipal `
      -UserId $currentUser `
      -LogonType Interactive `
      -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet `
      -MultipleInstances IgnoreNew `
      -StartWhenAvailable `
      -ExecutionTimeLimit (New-TimeSpan -Minutes 20) `
      -RestartCount 3 `
      -RestartInterval (New-TimeSpan -Minutes 5) `
      -AllowStartIfOnBatteries `
      -DontStopIfGoingOnBatteries
    $definition = New-ScheduledTask `
      -Action $taskAction `
      -Trigger $trigger `
      -Principal $principal `
      -Settings $settings `
      -Description "Foundry PostgreSQL strict scale snapshot and storage trend evidence"
    Register-ScheduledTask -TaskName $TaskName -InputObject $definition -Force | Out-Null
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "Status" {
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "RunOnce" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if (-not $task) { throw "Scheduled task is not installed: $TaskName" }
    Start-ScheduledTask -TaskName $TaskName
    if ($Wait) {
      $deadline = (Get-Date).AddMinutes($WaitTimeoutMinutes)
      do {
        Start-Sleep -Seconds 1
        $task = Get-ScheduledTask -TaskName $TaskName
      } while ($task.State -eq "Running" -and (Get-Date) -lt $deadline)
      if ($task.State -eq "Running") { throw "Scheduled task did not finish within $WaitTimeoutMinutes minutes" }
    }
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
  "Remove" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
    Get-TaskEvidence -Name $TaskName | ConvertTo-Json -Depth 6
  }
}
