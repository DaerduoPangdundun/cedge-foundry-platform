# Builds the native CAD JSON sanitizer into .codex-runtime/cad-takeoff/bin.
param(
    [switch]$Clean
)
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$sourceDir = Join-Path $PSScriptRoot "cad_json_sanitize"
$binDir = Join-Path $repoRoot ".codex-runtime\cad-takeoff\bin"
$buildDir = Join-Path $env:TEMP "cad-json-sanitize-build"
if ($Clean -and (Test-Path $buildDir)) { Remove-Item -Recurse -Force $buildDir }
New-Item -ItemType Directory -Force -Path $binDir | Out-Null
New-Item -ItemType Directory -Force -Path $buildDir | Out-Null
cmake -S $sourceDir -B $buildDir -G Ninja -DCMAKE_BUILD_TYPE=Release
if ($LASTEXITCODE -ne 0) { throw "cmake configure failed" }
cmake --build $buildDir
if ($LASTEXITCODE -ne 0) { throw "cmake build failed" }
Copy-Item (Join-Path $buildDir "cad_json_sanitize.exe") $binDir -Force
& (Join-Path $binDir "cad_json_sanitize.exe") --version 2>$null
"built: $(Join-Path $binDir 'cad_json_sanitize.exe')"
