param(
    [ValidateSet("InstallCredential", "RotateCredential", "CommitRotation", "RollbackCredential", "Start", "Stop", "Restart", "Status")]
    [string]$Action = "Status",
    [string]$WorkerId = "governed-task-worker",
    [string]$ApiBaseUrl = "http://127.0.0.1:8790",
    [string]$Registry = "config/governed-external-tasks.json",
    [switch]$CredentialFromStdin,
    [ValidateRange(5, 120)]
    [int]$RotationTimeoutSeconds = 30
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$runtimeDir = Join-Path $root ".platform\development-runtime\governed-task-worker"
$credentialDir = Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)) "FoundryPlatform\governed-task-worker"
$credentialPath = Join-Path $credentialDir "credential.dpapi"
$stagedCredentialPath = Join-Path $credentialDir "credential.staged.dpapi"
$previousCredentialPath = Join-Path $credentialDir "credential.previous.dpapi"
$statePath = Join-Path $runtimeDir "state.json"
$stdoutPath = Join-Path $runtimeDir "stdout.log"
$stderrPath = Join-Path $runtimeDir "stderr.log"
$workerScript = Join-Path $root "tools\maintenance\run_governed_external_task_worker.mjs"

function Write-WorkerMessage {
    param([string]$Message)
    Write-Host "[governed-worker] $Message"
}

function Ensure-RuntimeDirectory {
    New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
}

function Ensure-CredentialDirectory {
    New-Item -ItemType Directory -Force -Path $credentialDir | Out-Null
}

function Protect-FileForCurrentUser {
    param([string]$Path)
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $account = [System.Security.Principal.NTAccount]::new($identity)
    $security = [System.Security.AccessControl.FileSecurity]::new()
    $security.SetAccessRuleProtection($true, $false)
    $security.SetOwner($account)
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $account,
        [System.Security.AccessControl.FileSystemRights]::FullControl,
        [System.Security.AccessControl.InheritanceFlags]::None,
        [System.Security.AccessControl.PropagationFlags]::None,
        [System.Security.AccessControl.AccessControlType]::Allow
    )
    $security.SetAccessRule($rule)
    Set-Acl -LiteralPath $Path -AclObject $security
}

function Read-CredentialInput {
    $plain = if ($CredentialFromStdin) { [Console]::In.ReadToEnd() } else { Get-Clipboard -Raw }
    if (-not $plain -or $plain.Trim().Length -lt 20) {
        throw "Credential input does not contain a plausible platform API key."
    }
    return $plain.Trim()
}

function Write-DpapiCredential {
    param(
        [string]$Path,
        [string]$PlainText
    )
    Ensure-CredentialDirectory
    $secure = ConvertTo-SecureString $PlainText -AsPlainText -Force
    ConvertFrom-SecureString $secure | Set-Content -LiteralPath $Path -Encoding ASCII
    Protect-FileForCurrentUser -Path $Path
}

function Install-CredentialFromClipboard {
    $plain = Read-CredentialInput
    try {
        Write-DpapiCredential -Path $credentialPath -PlainText $plain
        Write-WorkerMessage "credential encrypted with Windows DPAPI for the current user"
    } finally {
        if (-not $CredentialFromStdin) { Set-Clipboard -Value " " }
        $plain = $null
    }
}

function Read-ApiKeyFromPath {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Worker credential is not installed at the expected protected path."
    }
    $secure = ConvertTo-SecureString ((Get-Content -LiteralPath $Path -Raw).Trim())
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
}

function Read-ApiKey {
    return Read-ApiKeyFromPath -Path $credentialPath
}

function Read-State {
    if (-not (Test-Path -LiteralPath $statePath)) { return $null }
    return Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
}

function Get-ManagedProcess {
    $state = Read-State
    if (-not $state -or -not $state.pid) { return $null }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($state.pid)" -ErrorAction SilentlyContinue
    if (-not $process) { return $null }
    $normalized = $process.CommandLine.Replace("\", "/")
    if ($normalized -notmatch "run_governed_external_task_worker\.mjs" -or $normalized -notmatch ([regex]::Escape($WorkerId))) {
        throw "PID $($state.pid) is not the governed task worker recorded in $statePath."
    }
    return $process
}

function Start-Worker {
    Ensure-RuntimeDirectory
    $existing = Get-ManagedProcess
    if ($existing) {
        Write-WorkerMessage "already running pid=$($existing.ProcessId)"
        return
    }
    try {
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "$ApiBaseUrl/api/ready" | Out-Null
    } catch {
        throw "Platform API is not ready at $ApiBaseUrl."
    }
    $apiKey = Read-ApiKey
    $previousKey = $env:FOUNDRY_GOVERNED_TASK_API_KEY
    $previousWorkerId = $env:FOUNDRY_GOVERNED_TASK_WORKER_ID
    try {
        $env:FOUNDRY_GOVERNED_TASK_API_KEY = $apiKey
        $env:FOUNDRY_GOVERNED_TASK_WORKER_ID = $WorkerId
        $process = Start-Process -FilePath "node.exe" `
            -ArgumentList @(
                $workerScript,
                "--watch",
                "--worker-id", $WorkerId,
                "--api-base-url", $ApiBaseUrl,
                "--registry", $Registry
            ) `
            -WorkingDirectory $root `
            -RedirectStandardOutput $stdoutPath `
            -RedirectStandardError $stderrPath `
            -WindowStyle Hidden `
            -PassThru
    } finally {
        if ($null -eq $previousKey) { Remove-Item Env:FOUNDRY_GOVERNED_TASK_API_KEY -ErrorAction SilentlyContinue } else { $env:FOUNDRY_GOVERNED_TASK_API_KEY = $previousKey }
        if ($null -eq $previousWorkerId) { Remove-Item Env:FOUNDRY_GOVERNED_TASK_WORKER_ID -ErrorAction SilentlyContinue } else { $env:FOUNDRY_GOVERNED_TASK_WORKER_ID = $previousWorkerId }
        $apiKey = $null
    }
    $state = [ordered]@{
        kind = "governed_task_worker_state"
        version = 1
        pid = $process.Id
        workerId = $WorkerId
        apiBaseUrl = $ApiBaseUrl
        registry = $Registry
        startedAt = (Get-Date).ToUniversalTime().ToString("o")
    }
    $state | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding UTF8
    Write-WorkerMessage "started pid=$($process.Id) workerId=$WorkerId"
}

function Stop-Worker {
    $process = Get-ManagedProcess
    if (-not $process) {
        Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
        Write-WorkerMessage "already stopped"
        return
    }
    Stop-Process -Id $process.ProcessId -Force
    $deadline = (Get-Date).AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 200
        $remaining = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
    } while ($remaining -and (Get-Date) -lt $deadline)
    if ($remaining) {
        throw "Worker PID $($process.ProcessId) did not stop within 10 seconds."
    }
    Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
    Write-WorkerMessage "stopped pid=$($process.ProcessId)"
}

function Get-CredentialIdentity {
    param([string]$ApiKey)
    $session = Invoke-RestMethod `
        -Method Get `
        -TimeoutSec 10 `
        -Uri "$ApiBaseUrl/api/v1/auth/session" `
        -Headers @{ Authorization = "Bearer $ApiKey" }
    if (-not $session.authenticated -or -not $session.principal.id) {
        throw "Platform API key did not authenticate a principal."
    }
    $permissions = @($session.principal.permissions)
    if ($permissions.Count -ne 1 -or $permissions[0] -ne "runtime.governed-tasks.worker") {
        throw "Platform API key must have only runtime.governed-tasks.worker permission."
    }
    return [pscustomobject]@{
        PrincipalId = [string]$session.principal.id
        Username = [string]$session.user.username
    }
}

function Get-WorkerSelfStatus {
    param([string]$ApiKey)
    $encodedWorkerId = [Uri]::EscapeDataString($WorkerId)
    return Invoke-RestMethod `
        -Method Get `
        -TimeoutSec 10 `
        -Uri "$ApiBaseUrl/api/v1/runtime/governed-tasks/workers/self?workerId=$encodedWorkerId" `
        -Headers @{ Authorization = "Bearer $ApiKey" }
}

function Assert-WorkerDrained {
    param([string]$ApiKey)
    $status = Get-WorkerSelfStatus -ApiKey $ApiKey
    if ($status.worker.desiredState -ne "draining") {
        throw "Drain the Worker in Control Panel before rotating its credential."
    }
    if ($status.worker.activeRunId) {
        throw "Worker still owns active run $($status.worker.activeRunId); wait for it to finish before rotation."
    }
    return $status
}

function Wait-WorkerCredentialReady {
    param([string]$ApiKey)
    $deadline = (Get-Date).AddSeconds($RotationTimeoutSeconds)
    do {
        $process = Get-ManagedProcess
        if ($process) {
            try {
                $status = Get-WorkerSelfStatus -ApiKey $ApiKey
                if (
                    $status.worker.status -eq "online" -and
                    $status.worker.desiredState -eq "draining" -and
                    [int]$status.worker.processId -eq [int]$process.ProcessId
                ) {
                    return $status
                }
            } catch {
                # The replacement process may not have sent its first heartbeat yet.
            }
        }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    throw "Rotated Worker did not become ready within ${RotationTimeoutSeconds}s."
}

function Rotate-Credential {
    if (Test-Path -LiteralPath $previousCredentialPath -PathType Leaf) {
        throw "A previous credential is still retained. Commit or roll back that rotation first."
    }
    $newKey = Read-CredentialInput
    $oldKey = Read-ApiKey
    $swapped = $false
    try {
        if ($newKey -eq $oldKey) {
            throw "The replacement credential must differ from the active credential."
        }
        $oldIdentity = Get-CredentialIdentity -ApiKey $oldKey
        $newIdentity = Get-CredentialIdentity -ApiKey $newKey
        if ($oldIdentity.PrincipalId -ne $newIdentity.PrincipalId) {
            throw "The replacement credential belongs to a different service account."
        }
        Assert-WorkerDrained -ApiKey $oldKey | Out-Null
        Remove-Item -LiteralPath $stagedCredentialPath -Force -ErrorAction SilentlyContinue
        Write-DpapiCredential -Path $stagedCredentialPath -PlainText $newKey
        Stop-Worker
        Move-Item -LiteralPath $credentialPath -Destination $previousCredentialPath
        Move-Item -LiteralPath $stagedCredentialPath -Destination $credentialPath
        Protect-FileForCurrentUser -Path $credentialPath
        Protect-FileForCurrentUser -Path $previousCredentialPath
        $swapped = $true
        Start-Worker
        Wait-WorkerCredentialReady -ApiKey $newKey | Out-Null
        Write-WorkerMessage "credential rotation verified; previous credential retained until CommitRotation"
    } catch {
        $rotationError = $_
        if ($swapped -and (Test-Path -LiteralPath $previousCredentialPath -PathType Leaf)) {
            Stop-Worker
            Remove-Item -LiteralPath $credentialPath -Force -ErrorAction SilentlyContinue
            Move-Item -LiteralPath $previousCredentialPath -Destination $credentialPath
            Protect-FileForCurrentUser -Path $credentialPath
            Start-Worker
            Wait-WorkerCredentialReady -ApiKey $oldKey | Out-Null
            Write-WorkerMessage "credential rotation failed and the previous credential was restored"
        } else {
            Remove-Item -LiteralPath $stagedCredentialPath -Force -ErrorAction SilentlyContinue
        }
        throw $rotationError
    } finally {
        if (-not $CredentialFromStdin) { Set-Clipboard -Value " " }
        $newKey = $null
        $oldKey = $null
    }
}

function Commit-CredentialRotation {
    if (-not (Test-Path -LiteralPath $previousCredentialPath -PathType Leaf)) {
        throw "No retained previous credential is available to commit."
    }
    $activeKey = Read-ApiKey
    try {
        Get-CredentialIdentity -ApiKey $activeKey | Out-Null
        Get-WorkerSelfStatus -ApiKey $activeKey | Out-Null
        Remove-Item -LiteralPath $previousCredentialPath -Force
        Write-WorkerMessage "credential rotation committed; retained previous credential removed"
    } finally {
        $activeKey = $null
    }
}

function Rollback-CredentialRotation {
    if (-not (Test-Path -LiteralPath $previousCredentialPath -PathType Leaf)) {
        throw "No retained previous credential is available to roll back."
    }
    $activeKey = Read-ApiKey
    $previousKey = Read-ApiKeyFromPath -Path $previousCredentialPath
    $swapped = $false
    try {
        Assert-WorkerDrained -ApiKey $activeKey | Out-Null
        Get-CredentialIdentity -ApiKey $previousKey | Out-Null
        Remove-Item -LiteralPath $stagedCredentialPath -Force -ErrorAction SilentlyContinue
        Stop-Worker
        Move-Item -LiteralPath $credentialPath -Destination $stagedCredentialPath
        Move-Item -LiteralPath $previousCredentialPath -Destination $credentialPath
        Protect-FileForCurrentUser -Path $credentialPath
        $swapped = $true
        Start-Worker
        Wait-WorkerCredentialReady -ApiKey $previousKey | Out-Null
        Remove-Item -LiteralPath $stagedCredentialPath -Force
        Write-WorkerMessage "credential rotation rolled back to the retained previous credential"
    } catch {
        $rollbackError = $_
        if ($swapped -and (Test-Path -LiteralPath $stagedCredentialPath -PathType Leaf)) {
            Stop-Worker
            Move-Item -LiteralPath $credentialPath -Destination $previousCredentialPath
            Move-Item -LiteralPath $stagedCredentialPath -Destination $credentialPath
            Protect-FileForCurrentUser -Path $credentialPath
            Protect-FileForCurrentUser -Path $previousCredentialPath
            Start-Worker
            Wait-WorkerCredentialReady -ApiKey $activeKey | Out-Null
        }
        throw $rollbackError
    } finally {
        $activeKey = $null
        $previousKey = $null
    }
}

function Show-Status {
    $process = Get-ManagedProcess
    $rotationPending = Test-Path -LiteralPath $previousCredentialPath -PathType Leaf
    if (-not $process) {
        Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
        Write-WorkerMessage "stopped credentialInstalled=$([bool](Test-Path -LiteralPath $credentialPath)) rotationPending=$rotationPending"
        return
    }
    Write-WorkerMessage "running pid=$($process.ProcessId) workerId=$WorkerId credentialInstalled=$([bool](Test-Path -LiteralPath $credentialPath)) rotationPending=$rotationPending"
}

Set-Location $root
switch ($Action) {
    "InstallCredential" { Install-CredentialFromClipboard }
    "RotateCredential" { Rotate-Credential }
    "CommitRotation" { Commit-CredentialRotation }
    "RollbackCredential" { Rollback-CredentialRotation }
    "Start" { Start-Worker; Show-Status }
    "Stop" { Stop-Worker }
    "Restart" { Stop-Worker; Start-Worker; Show-Status }
    "Status" { Show-Status }
}
