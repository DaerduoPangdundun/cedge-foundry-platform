$ErrorActionPreference = "Continue"

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\PLATFORM_APP_KEEPALIVE", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

try {
    $watchdog = Join-Path $PSScriptRoot "foundry_platform_watchdog.ps1"
    while ($true) {
        powershell -NoProfile -ExecutionPolicy Bypass -File $watchdog
        Start-Sleep -Seconds 300
    }
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
