param(
  [switch]$Apply,
  [string]$RuntimeRoot,
  [string]$PythonCommand = "py",
  [string]$PythonSelector = "-3.10"
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path
$resolvedRuntimeRoot = if ($RuntimeRoot) {
  [System.IO.Path]::GetFullPath($RuntimeRoot)
} else {
  Join-Path $repoRoot ".codex-runtime\cad-takeoff"
}
$venvRoot = Join-Path $resolvedRuntimeRoot "python"
$pythonExe = Join-Path $venvRoot "Scripts\python.exe"
$libreDwgVersion = "0.14.8578"
$libreDwgSha256 = "E5DBE20803F63641C98356AF8301A344A2CDB492B9EB574DE3BE953D763419C6"
$libreDwgUrl = "https://github.com/LibreDWG/libredwg/releases/download/$libreDwgVersion/libredwg-$libreDwgVersion-win64.zip"
$libreDwgZip = Join-Path $resolvedRuntimeRoot "libredwg-$libreDwgVersion-win64.zip"
$libreDwgRoot = Join-Path $resolvedRuntimeRoot "libredwg-$libreDwgVersion-win64"
$dwgread = Join-Path $libreDwgRoot "dwgread.exe"
$requirements = Join-Path $repoRoot "apps\connectors\python\cad_bridge\requirements.txt"
$bridge = Join-Path $repoRoot "apps\connectors\python\cad_bridge\bridge.py"
$nativeSource = Join-Path $repoRoot "apps\connectors\native\cad-geometry-kernel"
$nativeBuild = Join-Path $resolvedRuntimeRoot "native-build"
$nativeExecutable = Join-Path $nativeBuild "Release\foundry-cad-geometry-kernel.exe"

$plan = [ordered]@{
  mode = if ($Apply) { "apply" } else { "plan" }
  runtimeRoot = $resolvedRuntimeRoot
  python = [ordered]@{
    command = "$PythonCommand $PythonSelector"
    venv = $venvRoot
    requirements = $requirements
    expectedEzdxf = "1.4.4"
  }
  libreDwg = [ordered]@{
    version = $libreDwgVersion
    source = $libreDwgUrl
    expectedSha256 = $libreDwgSha256
    executable = $dwgread
    license = "GPL-3.0-or-later"
  }
  bridge = $bridge
  nativeScaleKernel = [ordered]@{
    source = $nativeSource
    build = $nativeBuild
    executable = $nativeExecutable
    capabilities = @("segment-topology", "stream-normalize-crcrlf", "dxf-scan-ascii-v3", "dxf-entity-index-v2", "dxf-proxy-evidence-v1", "step-spf-index-v1", "stl-facet-index-v1", "obj-triangle-index-v1", "ply-mesh-index-v1", "gltf2-structural-scan-v1", "gltf2-geometry-index-v2", "block-footprint-contacts-v1", "curve-topology-v1")
  }
}

if (-not $Apply) {
  $plan | ConvertTo-Json -Depth 6
  exit 0
}

New-Item -ItemType Directory -Force -Path $resolvedRuntimeRoot | Out-Null
if (-not (Test-Path -LiteralPath $pythonExe)) {
  & $PythonCommand $PythonSelector -m venv $venvRoot
  if ($LASTEXITCODE -ne 0) { throw "Python virtual environment creation failed." }
}
& $pythonExe -m pip install --disable-pip-version-check --requirement $requirements
if ($LASTEXITCODE -ne 0) { throw "Python CAD dependencies installation failed." }

if (-not (Test-Path -LiteralPath $libreDwgZip)) {
  Invoke-WebRequest -Headers @{ "User-Agent" = "foundry-platform-cad-connector" } -Uri $libreDwgUrl -OutFile $libreDwgZip
}
$actualSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $libreDwgZip).Hash.ToUpperInvariant()
if ($actualSha256 -ne $libreDwgSha256) {
  throw "LibreDWG archive checksum mismatch. Expected $libreDwgSha256 but found $actualSha256."
}
if (-not (Test-Path -LiteralPath $dwgread)) {
  $temporaryExpand = Join-Path $resolvedRuntimeRoot ".libredwg-expand-$([Guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Path $temporaryExpand | Out-Null
  try {
    Expand-Archive -LiteralPath $libreDwgZip -DestinationPath $temporaryExpand
    if (-not (Test-Path -LiteralPath (Join-Path $temporaryExpand "dwgread.exe"))) {
      throw "LibreDWG archive did not contain dwgread.exe."
    }
    Move-Item -LiteralPath $temporaryExpand -Destination $libreDwgRoot
  } finally {
    if (Test-Path -LiteralPath $temporaryExpand) {
      Remove-Item -LiteralPath $temporaryExpand -Recurse -Force
    }
  }
}

$ezdxfVersion = (& $pythonExe -c "import ezdxf; print(ezdxf.__version__)").Trim()
if ($LASTEXITCODE -ne 0 -or $ezdxfVersion -ne "1.4.4") {
  throw "Expected ezdxf 1.4.4 but found '$ezdxfVersion'."
}
$dwgreadVersion = (& $dwgread --version 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw "GNU LibreDWG dwgread verification failed." }

& cmake -S $nativeSource -B $nativeBuild -A x64 -DCMAKE_BUILD_TYPE=Release
if ($LASTEXITCODE -ne 0) { throw "C++ CAD scale kernel configuration failed." }
& cmake --build $nativeBuild --config Release --parallel
if ($LASTEXITCODE -ne 0) { throw "C++ CAD scale kernel build failed." }
& ctest --test-dir $nativeBuild -C Release --output-on-failure
if ($LASTEXITCODE -ne 0) { throw "C++ CAD scale kernel tests failed." }
if (-not (Test-Path -LiteralPath $nativeExecutable)) {
  $nativeExecutable = Join-Path $nativeBuild "foundry-cad-geometry-kernel.exe"
}
if (-not (Test-Path -LiteralPath $nativeExecutable)) {
  throw "C++ CAD scale kernel executable was not produced."
}
$nativeVersion = (& $nativeExecutable --probe 2>&1 | Out-String).Trim()
if (
  $LASTEXITCODE -ne 0 `
  -or $nativeVersion -notmatch "segment-topology" `
  -or $nativeVersion -notmatch "stream-normalize-crcrlf" `
  -or $nativeVersion -notmatch "dxf-scan-ascii-v3" `
  -or $nativeVersion -notmatch "dxf-entity-index-v2" `
  -or $nativeVersion -notmatch "dxf-proxy-evidence-v1" `
  -or $nativeVersion -notmatch "step-spf-index-v1" `
  -or $nativeVersion -notmatch "stl-facet-index-v1" `
  -or $nativeVersion -notmatch "obj-triangle-index-v1" `
  -or $nativeVersion -notmatch "ply-mesh-index-v1" `
  -or $nativeVersion -notmatch "gltf2-structural-scan-v1" `
  -or $nativeVersion -notmatch "gltf2-geometry-index-v2" `
  -or $nativeVersion -notmatch "block-footprint-contacts-v1" `
  -or $nativeVersion -notmatch "curve-topology-v1"
) {
  throw "C++ CAD scale kernel probe did not expose all required capabilities."
}

$result = [ordered]@{
  ok = $true
  mode = "apply"
  runtimeRoot = $resolvedRuntimeRoot
  pythonPath = $pythonExe
  ezdxfVersion = $ezdxfVersion
  dwgreadPath = $dwgread
  dwgreadVersion = $dwgreadVersion
  nativeGeometryKernelPath = $nativeExecutable
  nativeGeometryKernelVersion = $nativeVersion
  libreDwgArchiveSha256 = $actualSha256
  bridgePath = $bridge
  env = [ordered]@{
    CAD_CONNECTOR_PYTHON_PATH = $pythonExe
    CAD_CONNECTOR_DWGREAD_PATH = $dwgread
    CAD_CONNECTOR_BRIDGE_PATH = $bridge
    CAD_NATIVE_GEOMETRY_KERNEL_PATH = $nativeExecutable
    CAD_NATIVE_GEOMETRY_REQUIRED = "1"
  }
}
$result | ConvertTo-Json -Depth 6
