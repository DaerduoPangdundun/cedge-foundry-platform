param(
    [ValidateSet("Start", "Stop", "Restart", "Status")]
    [string]$Action = "Status",
    [switch]$SkipBuild,
    [int]$StartupTimeoutSeconds = 90,
    [ValidateRange(10, 180)]
    [int]$GracefulShutdownTimeoutSeconds = 45
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$composeEnv = Join-Path $root "compose.env"
$runtimeDir = Join-Path $root ".platform\development-runtime"
$credentialDir = Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)) "FoundryPlatform\development-runtime"
$controlCredentialPath = Join-Path $credentialDir "control-token.dpapi"
$logDir = Join-Path $runtimeDir "logs"
$statePath = Join-Path $runtimeDir "state.json"
$apiLog = Join-Path $logDir "api.stdout.log"
$apiErrorLog = Join-Path $logDir "api.stderr.log"
$webLog = Join-Path $logDir "web.stdout.log"
$webErrorLog = Join-Path $logDir "web.stderr.log"
$apiPort = 8790
$webPort = 5174
$apiReadyUrl = "http://127.0.0.1:$apiPort/api/ready"
$apiHealthUrl = "http://127.0.0.1:$apiPort/api/health"
$apiShutdownUrl = "http://127.0.0.1:$apiPort/api/v1/runtime/control/shutdown"
$webUrl = "http://127.0.0.1:$webPort/foundry?section=overview"
$infrastructureContainers = @(
    "foundry-platform-postgres",
    "foundry-platform-redis",
    "foundry-platform-milvus",
    "foundry-platform-milvus-minio",
    "foundry-platform-milvus-etcd"
)

function Write-RuntimeMessage {
    param([string]$Message)
    Write-Host "[foundry-dev] $Message"
}

function Invoke-WithRuntimeMutationLock {
    param([scriptblock]$Operation)
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try {
        $rootDigest = (
            [BitConverter]::ToString(
                $sha256.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))
            ).Replace("-", "")
        ).Substring(0, 24)
    } finally {
        $sha256.Dispose()
    }
    $mutex = [Threading.Mutex]::new($false, "Local\FoundryPlatformDevelopmentRuntime-$rootDigest")
    $acquired = $false
    try {
        try {
            $acquired = $mutex.WaitOne([TimeSpan]::FromSeconds($StartupTimeoutSeconds))
        } catch [Threading.AbandonedMutexException] {
            $acquired = $true
        }
        if (-not $acquired) {
            throw "Timed out waiting for another development runtime operation for $root"
        }
        & $Operation
    } finally {
        if ($acquired) {
            $mutex.ReleaseMutex()
        }
        $mutex.Dispose()
    }
}

function Archive-RuntimeLog {
    param(
        [string]$Path,
        [string]$StreamName
    )
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        return $Path
    }
    $item = Get-Item -LiteralPath $Path
    if ($item.Length -le 0) {
        return $Path
    }
    $archiveDir = Join-Path $logDir "archive"
    New-Item -ItemType Directory -Force -Path $archiveDir | Out-Null
    $timestamp = $item.LastWriteTimeUtc.ToString("yyyyMMddTHHmmssfffZ")
    $candidate = Join-Path $archiveDir "$StreamName.$timestamp.log"
    $counter = 1
    while (Test-Path -LiteralPath $candidate) {
        $candidate = Join-Path $archiveDir "$StreamName.$timestamp.$counter.log"
        $counter += 1
    }
    $deadline = (Get-Date).AddSeconds(10)
    do {
        try {
            Move-Item -LiteralPath $Path -Destination $candidate
            break
        } catch {
            if ((Get-Date) -ge $deadline) {
                $runTimestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssfffZ")
                $runPath = Join-Path $logDir "$StreamName.$runTimestamp.active.log"
                Write-RuntimeMessage "previous $StreamName log remains locked; preserving it and using $([IO.Path]::GetFileName($runPath))"
                return $runPath
            }
            Start-Sleep -Milliseconds 250
        }
    } while ($true)
    Write-RuntimeMessage "archived previous $StreamName log as $([IO.Path]::GetFileName($candidate))"
    return $Path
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

function Ensure-RuntimeControlCredential {
    if (Test-Path -LiteralPath $controlCredentialPath -PathType Leaf) {
        return
    }
    New-Item -ItemType Directory -Force -Path $credentialDir | Out-Null
    $bytes = [byte[]]::new(32)
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
        $token = [Convert]::ToBase64String($bytes)
        $secure = ConvertTo-SecureString $token -AsPlainText -Force
        ConvertFrom-SecureString $secure | Set-Content -LiteralPath $controlCredentialPath -Encoding ASCII
        Protect-FileForCurrentUser -Path $controlCredentialPath
    } finally {
        $rng.Dispose()
        [Array]::Clear($bytes, 0, $bytes.Length)
        $token = $null
    }
    Write-RuntimeMessage "installed a DPAPI-protected local runtime control credential"
}

function Read-RuntimeControlToken {
    if (-not (Test-Path -LiteralPath $controlCredentialPath -PathType Leaf)) {
        throw "Runtime control credential is not installed."
    }
    $secure = ConvertTo-SecureString ((Get-Content -LiteralPath $controlCredentialPath -Raw).Trim())
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
}

function Get-PortListener {
    param([int]$Port)
    return Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
        Select-Object -First 1
}

function Get-ListenerProcess {
    param([int]$Port)
    $listener = Get-PortListener -Port $Port
    if (-not $listener) {
        return $null
    }
    return Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
}

function Test-ManagedCommand {
    param(
        [ValidateSet("api", "web")]
        [string]$Role,
        [string]$CommandLine
    )
    if (-not $CommandLine) {
        return $false
    }
    $normalizedCommand = $CommandLine.Replace("\", "/")
    $normalizedRoot = $root.Replace("\", "/")
    if ($Role -eq "api") {
        # The launcher may restart under Node's environment-proxy mode. In that
        # mode Windows can expose the canonical dist entrypoint as the listener
        # owner even though it was created by this managed runtime.
        $apiLauncher = ([regex]::Escape($normalizedRoot) + "/tools/deployment/start_foundry_platform_api\.mjs")
        $relativeApiLauncher = "(?:^|\s)tools/deployment/start_foundry_platform_api\.mjs"
        $apiEntrypoint = ([regex]::Escape($normalizedRoot) + "/apps/api/dist/server\.js")
        $relativeApiEntrypoint = "(?:^|\s)apps/api/dist/server\.js"
        return ($normalizedCommand -match $apiLauncher -or $normalizedCommand -match $relativeApiLauncher) -or
            ($normalizedCommand -match $apiEntrypoint -or $normalizedCommand -match $relativeApiEntrypoint)
    }
    $viteEntrypoint = ([regex]::Escape($normalizedRoot) + "/node_modules/.*vite/bin/vite\.js")
    $relativeViteEntrypoint = "(?:^|\s)node_modules/vite/bin/vite\.js"
    return ($normalizedCommand -match $viteEntrypoint -or $normalizedCommand -match $relativeViteEntrypoint) `
        -and $normalizedCommand -match "apps/foundry-web" `
        -and $normalizedCommand -match "--port\s+5174(?:\s|$)"
}

function Assert-ManagedPortOwner {
    param(
        [ValidateSet("api", "web")]
        [string]$Role,
        [int]$Port
    )
    $process = Get-ListenerProcess -Port $Port
    if (-not $process) {
        return $null
    }
    if (-not (Test-ManagedCommand -Role $Role -CommandLine $process.CommandLine)) {
        throw "Port $Port is owned by unmanaged PID $($process.ProcessId): $($process.CommandLine)"
    }
    return $process
}

function Get-ManagedProcessCandidates {
    param(
        [ValidateSet("api", "web")]
        [string]$Role
    )
    return @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { Test-ManagedCommand -Role $Role -CommandLine $_.CommandLine })
}

function Get-ProcessAncestorIds {
    param([int]$ProcessId)
    $ancestorIds = [Collections.Generic.HashSet[int]]::new()
    $currentId = $ProcessId
    while ($currentId -gt 0) {
        $current = Get-CimInstance Win32_Process -Filter "ProcessId=$currentId" -ErrorAction SilentlyContinue
        if (-not $current) {
            break
        }
        $parentId = [int]$current.ParentProcessId
        if ($parentId -le 0 -or -not $ancestorIds.Add($parentId)) {
            break
        }
        $currentId = $parentId
    }
    return $ancestorIds
}

function Assert-NoManagedProcessOrphans {
    param(
        [ValidateSet("api", "web")]
        [string]$Role,
        $ActiveProcess
    )
    $allowedIds = [Collections.Generic.HashSet[int]]::new()
    if ($ActiveProcess) {
        $null = $allowedIds.Add([int]$ActiveProcess.ProcessId)
        foreach ($ancestorId in (Get-ProcessAncestorIds -ProcessId ([int]$ActiveProcess.ProcessId))) {
            $null = $allowedIds.Add([int]$ancestorId)
        }
    }
    $orphans = @(Get-ManagedProcessCandidates -Role $Role |
        Where-Object { -not $allowedIds.Contains([int]$_.ProcessId) })
    if ($orphans.Count -gt 0) {
        $details = ($orphans | ForEach-Object { "PID $($_.ProcessId): $($_.CommandLine)" }) -join "; "
        throw "Found orphaned $Role process(es) for this workspace: $details"
    }
}

function Wait-HttpReady {
    param(
        [string]$Url,
        [int]$TimeoutSeconds = $StartupTimeoutSeconds
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri $Url
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
                return
            }
        } catch {
            # The service may still be starting.
        }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    throw "Timed out waiting for $Url"
}

function Wait-ContainerHealthy {
    param(
        [string]$Container,
        [int]$TimeoutSeconds = $StartupTimeoutSeconds
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $state = docker inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' $Container 2>$null
        if ($LASTEXITCODE -eq 0 -and $state.Trim() -eq "running|healthy") {
            return
        }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    throw "Container $Container did not become healthy. Last state: $state"
}

function Ensure-Infrastructure {
    if (-not (Test-Path -LiteralPath $composeEnv)) {
        throw "compose.env is missing. Run npm run docker:init first."
    }
    & (Join-Path $PSScriptRoot "stage_docker_secrets.ps1") -EnvFile $composeEnv
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to stage Docker runtime secrets."
    }
    Write-RuntimeMessage "stopping the full-Docker app owner before host development starts"
    & docker compose --env-file $composeEnv stop foundry-platform-app
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to stop foundry-platform-app."
    }
    Write-RuntimeMessage "starting Docker infrastructure"
    & docker compose --env-file $composeEnv up -d postgres redis milvus-etcd milvus-minio milvus-standalone
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to start Docker infrastructure."
    }
    foreach ($container in $infrastructureContainers) {
        Wait-ContainerHealthy -Container $container
    }
}

function Start-HostProcesses {
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    Ensure-RuntimeControlCredential
    $apiProcess = Assert-ManagedPortOwner -Role api -Port $apiPort
    $webProcess = Assert-ManagedPortOwner -Role web -Port $webPort
    Assert-NoManagedProcessOrphans -Role api -ActiveProcess $apiProcess
    Assert-NoManagedProcessOrphans -Role web -ActiveProcess $webProcess

    if (-not $SkipBuild -and -not $apiProcess) {
        Write-RuntimeMessage "building the canonical API and workspace packages"
        & npm.cmd --prefix apps/api run build
        if ($LASTEXITCODE -ne 0) {
            throw "API build failed."
        }
    }

    if (-not $apiProcess) {
        Write-RuntimeMessage "starting API"
        $apiLogPath = Archive-RuntimeLog -Path $apiLog -StreamName "api.stdout"
        $apiErrorLogPath = Archive-RuntimeLog -Path $apiErrorLog -StreamName "api.stderr"
        $controlToken = Read-RuntimeControlToken
        $previousControlToken = $env:FOUNDRY_RUNTIME_CONTROL_TOKEN
        try {
            $env:FOUNDRY_RUNTIME_CONTROL_TOKEN = $controlToken
            $apiEntrypoint = Join-Path $root "tools\deployment\start_foundry_platform_api.mjs"
            Start-Process -FilePath "node.exe" `
                -ArgumentList $apiEntrypoint `
                -WorkingDirectory $root `
                -RedirectStandardOutput $apiLogPath `
                -RedirectStandardError $apiErrorLogPath `
                -WindowStyle Hidden | Out-Null
        } finally {
            if ($null -eq $previousControlToken) {
                Remove-Item Env:FOUNDRY_RUNTIME_CONTROL_TOKEN -ErrorAction SilentlyContinue
            } else {
                $env:FOUNDRY_RUNTIME_CONTROL_TOKEN = $previousControlToken
            }
            $controlToken = $null
        }
    } else {
        Write-RuntimeMessage "adopting existing API PID $($apiProcess.ProcessId)"
    }

    # Vite proxies API and collaboration traffic. Establish the API listener first so
    # frontend startup cannot record transient proxy failures as runtime errors.
    Wait-HttpReady -Url $apiReadyUrl

    if (-not $webProcess) {
        Write-RuntimeMessage "starting Vite"
        $webLogPath = Archive-RuntimeLog -Path $webLog -StreamName "web.stdout"
        $webErrorLogPath = Archive-RuntimeLog -Path $webErrorLog -StreamName "web.stderr"
        # Launch Vite directly instead of through npm.cmd. Stopping the listener then
        # closes the redirected log handles as well, without leaving cmd/npm ancestors.
        $viteEntrypoint = Join-Path $root "node_modules\vite\bin\vite.js"
        Start-Process -FilePath "node.exe" `
            -ArgumentList $viteEntrypoint, "apps/foundry-web", "--host", "127.0.0.1", "--port", $webPort `
            -WorkingDirectory $root `
            -RedirectStandardOutput $webLogPath `
            -RedirectStandardError $webErrorLogPath `
            -WindowStyle Hidden | Out-Null
    } else {
        Write-RuntimeMessage "adopting existing Vite PID $($webProcess.ProcessId)"
    }

    Wait-HttpReady -Url $webUrl
    $apiProcess = Assert-ManagedPortOwner -Role api -Port $apiPort
    $webProcess = Assert-ManagedPortOwner -Role web -Port $webPort
    if (-not $apiProcess -or -not $webProcess) {
        throw "Development listeners disappeared during startup."
    }
    Assert-NoManagedProcessOrphans -Role api -ActiveProcess $apiProcess
    Assert-NoManagedProcessOrphans -Role web -ActiveProcess $webProcess

    Write-DevelopmentRuntimeState -ApiProcess $apiProcess -WebProcess $webProcess
}

function Write-DevelopmentRuntimeState {
    param(
        $ApiProcess,
        $WebProcess
    )
    $state = [ordered]@{
        kind = "foundry_development_runtime_state"
        version = 2
        updatedAt = (Get-Date).ToUniversalTime().ToString("o")
        root = $root
        api = [ordered]@{
            pid = $ApiProcess.ProcessId
            port = $apiPort
            readyUrl = $apiReadyUrl
            shutdownMode = "loopback-token"
        }
        web = [ordered]@{ pid = $WebProcess.ProcessId; port = $webPort; url = $webUrl }
        infrastructure = $infrastructureContainers
    }
    $temporaryStatePath = "$statePath.tmp"
    $state | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $temporaryStatePath -Encoding UTF8
    Move-Item -LiteralPath $temporaryStatePath -Destination $statePath -Force
}

function Request-GracefulApiShutdown {
    if (-not (Test-Path -LiteralPath $controlCredentialPath -PathType Leaf)) {
        Write-RuntimeMessage "runtime control credential is unavailable; graceful shutdown cannot be requested"
        return $false
    }
    $controlToken = Read-RuntimeControlToken
    try {
        $response = Invoke-WebRequest -UseBasicParsing `
            -Method Post `
            -TimeoutSec 5 `
            -Uri $apiShutdownUrl `
            -Headers @{
                "X-Foundry-Runtime-Control" = $controlToken
                "X-Requested-With" = "FoundryDevelopmentRuntimeManager"
            }
        return $response.StatusCode -eq 202
    } catch {
        Write-RuntimeMessage "graceful API shutdown request was not accepted: $($_.Exception.Message)"
        return $false
    } finally {
        $controlToken = $null
    }
}

function Wait-PortClosed {
    param(
        [int]$Port,
        [int]$TimeoutSeconds
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        Start-Sleep -Milliseconds 250
        $listener = Get-PortListener -Port $Port
    } while ($listener -and (Get-Date) -lt $deadline)
    return -not $listener
}

function Stop-ManagedPort {
    param(
        [ValidateSet("api", "web")]
        [string]$Role,
        [int]$Port
    )
    $process = Assert-ManagedPortOwner -Role $Role -Port $Port
    if (-not $process) {
        Write-RuntimeMessage "$Role is already stopped"
        return
    }
    Write-RuntimeMessage "stopping $Role PID $($process.ProcessId)"
    if ($Role -eq "api" -and (Request-GracefulApiShutdown)) {
        if (Wait-PortClosed -Port $Port -TimeoutSeconds $GracefulShutdownTimeoutSeconds) {
            Write-RuntimeMessage "api drained and stopped gracefully"
            return
        }
        Write-RuntimeMessage "graceful API shutdown exceeded ${GracefulShutdownTimeoutSeconds}s; using forced fallback"
    }
    Stop-Process -Id $process.ProcessId -Force
    if (-not (Wait-PortClosed -Port $Port -TimeoutSeconds 15)) {
        throw "Port $Port did not close after stopping $Role."
    }
}

function Stop-DevelopmentRuntime {
    Stop-ManagedPort -Role web -Port $webPort
    Stop-ManagedPort -Role api -Port $apiPort
    Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
    Write-RuntimeMessage "host processes stopped; Docker infrastructure remains running"
}

function Get-DevelopmentRuntimeStatus {
    $apiProcess = Assert-ManagedPortOwner -Role api -Port $apiPort
    $webProcess = Assert-ManagedPortOwner -Role web -Port $webPort
    if (-not $apiProcess -or -not $webProcess) {
        throw "Development runtime is incomplete. API PID=$($apiProcess.ProcessId), web PID=$($webProcess.ProcessId)"
    }
    Assert-NoManagedProcessOrphans -Role api -ActiveProcess $apiProcess
    Assert-NoManagedProcessOrphans -Role web -ActiveProcess $webProcess
    Wait-HttpReady -Url $apiReadyUrl -TimeoutSeconds 10
    Wait-HttpReady -Url $apiHealthUrl -TimeoutSeconds 10
    Wait-HttpReady -Url $webUrl -TimeoutSeconds 10
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "check_docker_runtime.ps1") -Mode Development
    if ($LASTEXITCODE -ne 0) {
        throw "Development Docker ownership check failed."
    }
    Write-DevelopmentRuntimeState -ApiProcess $apiProcess -WebProcess $webProcess
    Write-RuntimeMessage "ready apiPid=$($apiProcess.ProcessId) webPid=$($webProcess.ProcessId)"
}

Set-Location $root
Invoke-WithRuntimeMutationLock {
    switch ($Action) {
        "Start" {
            Ensure-Infrastructure
            Start-HostProcesses
            Get-DevelopmentRuntimeStatus
        }
        "Stop" {
            Stop-DevelopmentRuntime
        }
        "Restart" {
            Stop-DevelopmentRuntime
            Ensure-Infrastructure
            Start-HostProcesses
            Get-DevelopmentRuntimeStatus
        }
        "Status" {
            Get-DevelopmentRuntimeStatus
        }
    }
}
