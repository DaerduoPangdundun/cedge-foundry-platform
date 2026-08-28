param(
    [ValidateSet("Start", "Stop", "Restart", "Status")]
    [string]$Action = "Status",
    [ValidateRange(5, 120)]
    [int]$StartupTimeoutSeconds = 30,
    [switch]$EnableGmailSendWriteback
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$runtimeDir = Join-Path $root ".platform\development-runtime\hk-school-connectors"

$services = @(
    [ordered]@{
        name = "openapply"
        port = 8861
        portEnvironment = "OPENAPPLY_CONNECTOR_SERVICE_PORT"
        script = "apps\connectors\dist\apps\connectors\src\vendors\openapply\server.js"
    },
    [ordered]@{
        name = "microsoft-graph-education"
        port = 8862
        portEnvironment = "MICROSOFT_GRAPH_CONNECTOR_SERVICE_PORT"
        script = "apps\connectors\dist\apps\connectors\src\vendors\microsoft_graph_education\server.js"
    },
    [ordered]@{
        name = "school-knowledge"
        port = 8863
        portEnvironment = "SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_PORT"
        script = "apps\connectors\dist\apps\connectors\src\vendors\school_knowledge\server.js"
    },
    [ordered]@{
        name = "gmail-personal"
        port = 8864
        portEnvironment = "GMAIL_CONNECTOR_SERVICE_PORT"
        script = "apps\connectors\dist\apps\connectors\src\vendors\gmail_personal\server.js"
    }
)

function Ensure-RuntimeDirectory {
    New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
}

function Get-ServicePaths {
    param([hashtable]$Service)
    return [ordered]@{
        script = Join-Path $root $Service.script
        state = Join-Path $runtimeDir "$($Service.name).state.json"
        stdout = Join-Path $runtimeDir "$($Service.name).stdout.log"
        stderr = Join-Path $runtimeDir "$($Service.name).stderr.log"
    }
}

function Read-ServiceState {
    param([hashtable]$Service)
    $paths = Get-ServicePaths -Service $Service
    if (-not (Test-Path -LiteralPath $paths.state -PathType Leaf)) { return $null }
    return Get-Content -LiteralPath $paths.state -Raw | ConvertFrom-Json
}

function Get-ManagedServiceProcess {
    param([hashtable]$Service)
    $state = Read-ServiceState -Service $Service
    if (-not $state -or -not $state.pid) { return $null }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($state.pid)" -ErrorAction SilentlyContinue
    if (-not $process) { return $null }
    $expectedScript = (Get-ServicePaths -Service $Service).script.Replace("\", "/")
    $commandLine = ([string]$process.CommandLine).Replace("\", "/")
    if ($commandLine.IndexOf($expectedScript, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw "PID $($state.pid) does not belong to the managed $($Service.name) connector service."
    }
    return $process
}

function Get-PortOwner {
    param([int]$Port)
    return Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
}

function Get-Health {
    param([hashtable]$Service)
    try {
        return Invoke-RestMethod -Uri "http://127.0.0.1:$($Service.port)/health" -TimeoutSec 3
    } catch {
        return $null
    }
}

function Start-ConnectorService {
    param([hashtable]$Service)
    Ensure-RuntimeDirectory
    $paths = Get-ServicePaths -Service $Service
    if (-not (Test-Path -LiteralPath $paths.script -PathType Leaf)) {
        throw "Missing compiled connector service: $($paths.script). Run npm --prefix apps/connectors run build."
    }
    $existing = Get-ManagedServiceProcess -Service $Service
    if ($existing) {
        Write-Host "[hk-school-connectors] $($Service.name) already running pid=$($existing.ProcessId)"
        return
    }
    $portOwner = Get-PortOwner -Port $Service.port
    if ($portOwner) {
        throw "Port $($Service.port) is already owned by unmanaged PID $($portOwner.OwningProcess)."
    }

    $previousPort = [Environment]::GetEnvironmentVariable($Service.portEnvironment, "Process")
    $previousGmailSend = [Environment]::GetEnvironmentVariable("GMAIL_ENABLE_SEND_WRITEBACK", "Process")
    try {
        [Environment]::SetEnvironmentVariable($Service.portEnvironment, [string]$Service.port, "Process")
        if ($Service.name -eq "gmail-personal") {
            [Environment]::SetEnvironmentVariable(
                "GMAIL_ENABLE_SEND_WRITEBACK",
                $(if ($EnableGmailSendWriteback) { "true" } else { $null }),
                "Process"
            )
        }
        $process = Start-Process -FilePath "node.exe" `
            -ArgumentList @($paths.script) `
            -WorkingDirectory $root `
            -RedirectStandardOutput $paths.stdout `
            -RedirectStandardError $paths.stderr `
            -WindowStyle Hidden `
            -PassThru
    } finally {
        [Environment]::SetEnvironmentVariable($Service.portEnvironment, $previousPort, "Process")
        [Environment]::SetEnvironmentVariable("GMAIL_ENABLE_SEND_WRITEBACK", $previousGmailSend, "Process")
    }

    $state = [ordered]@{
        kind = "hk_school_connector_service_state"
        version = 1
        name = $Service.name
        pid = $process.Id
        port = $Service.port
        url = "http://127.0.0.1:$($Service.port)"
        script = $Service.script.Replace("\", "/")
        startedAt = (Get-Date).ToUniversalTime().ToString("o")
        gmailSendWritebackEnabled = $Service.name -eq "gmail-personal" -and $EnableGmailSendWriteback
    }
    $state | ConvertTo-Json | Set-Content -LiteralPath $paths.state -Encoding UTF8

    $deadline = (Get-Date).AddSeconds($StartupTimeoutSeconds)
    do {
        $health = Get-Health -Service $Service
        if ($health -and $health.connectorId) {
            Write-Host "[hk-school-connectors] $($Service.name) ready pid=$($process.Id) url=$($state.url)"
            return
        }
        if ($process.HasExited) {
            $stderr = if (Test-Path -LiteralPath $paths.stderr) { Get-Content -LiteralPath $paths.stderr -Tail 20 | Out-String } else { "" }
            throw "$($Service.name) exited during startup. $stderr"
        }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    throw "$($Service.name) did not become healthy within $StartupTimeoutSeconds seconds."
}

function Stop-ConnectorService {
    param([hashtable]$Service)
    $paths = Get-ServicePaths -Service $Service
    $process = Get-ManagedServiceProcess -Service $Service
    if (-not $process) {
        Remove-Item -LiteralPath $paths.state -Force -ErrorAction SilentlyContinue
        Write-Host "[hk-school-connectors] $($Service.name) already stopped"
        return
    }
    Stop-Process -Id $process.ProcessId
    $deadline = (Get-Date).AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 200
        $remaining = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
    } while ($remaining -and (Get-Date) -lt $deadline)
    if ($remaining) { throw "$($Service.name) PID $($process.ProcessId) did not stop within 10 seconds." }
    Remove-Item -LiteralPath $paths.state -Force -ErrorAction SilentlyContinue
    Write-Host "[hk-school-connectors] $($Service.name) stopped pid=$($process.ProcessId)"
}

function Show-Status {
    foreach ($service in $services) {
        $process = Get-ManagedServiceProcess -Service $service
        $health = Get-Health -Service $service
        [pscustomobject]@{
            Name = $service.name
            Port = $service.port
            Pid = if ($process) { $process.ProcessId } else { $null }
            Process = if ($process) { "running" } else { "stopped" }
            Health = if ($health) { "ready" } else { "unavailable" }
            ConnectorId = if ($health) { $health.connectorId } else { $null }
        }
    }
}

switch ($Action) {
    "Start" { foreach ($service in $services) { Start-ConnectorService -Service $service } }
    "Stop" { foreach ($service in @($services[($services.Count - 1)..0])) { Stop-ConnectorService -Service $service } }
    "Restart" {
        foreach ($service in @($services[($services.Count - 1)..0])) { Stop-ConnectorService -Service $service }
        foreach ($service in $services) { Start-ConnectorService -Service $service }
    }
    "Status" { Show-Status | Format-Table -AutoSize }
}
