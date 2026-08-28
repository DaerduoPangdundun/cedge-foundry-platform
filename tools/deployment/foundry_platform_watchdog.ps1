$ErrorActionPreference = "Stop"

# Scheduled recovery uses the same canonical development runtime manager as
# interactive operation. Keeping a second launcher here previously allowed the
# watchdog to start a stale root build while the repository uses apps/api/dist.
& powershell.exe -NoProfile -ExecutionPolicy Bypass `
    -File (Join-Path $PSScriptRoot "manage_development_runtime.ps1") `
    -Action Start
exit $LASTEXITCODE
