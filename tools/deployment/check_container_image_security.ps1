param(
    [string]$Image = "foundry-platform-app:local",
    [string]$OutputDirectory = ".platform/image-security"
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$resolvedOutputDirectory = if ([System.IO.Path]::IsPathRooted($OutputDirectory)) {
    [System.IO.Path]::GetFullPath($OutputDirectory)
} else {
    [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputDirectory))
}

New-Item -ItemType Directory -Force -Path $resolvedOutputDirectory | Out-Null

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
    throw "Container image '$Image' does not exist in the local Docker image store."
}

docker scout version *> $null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Scout is unavailable. Install or enable Docker Scout before running the image security gate."
}

$safeImageName = ($Image -replace '[^A-Za-z0-9._-]', '_')
$sbomPath = Join-Path $resolvedOutputDirectory "$safeImageName.spdx.json"
$allCvesPath = Join-Path $resolvedOutputDirectory "$safeImageName.cves.sarif.json"
$fixableCvesPath = Join-Path $resolvedOutputDirectory "$safeImageName.fixable-critical-high.sarif.json"
$metadataPath = Join-Path $resolvedOutputDirectory "$safeImageName.metadata.json"
$localImage = "local://$Image"

docker scout sbom --format spdx --output $sbomPath $localImage
if ($LASTEXITCODE -ne 0) {
    throw "Docker Scout failed to generate the SPDX SBOM for '$Image'."
}

docker scout cves --format sarif --output $allCvesPath $localImage
if ($LASTEXITCODE -ne 0) {
    throw "Docker Scout failed to generate the complete vulnerability report for '$Image'."
}

$inspect = docker image inspect $Image | ConvertFrom-Json
$imageRecord = $inspect | Select-Object -First 1
$metadata = [ordered]@{
    schemaVersion = 1
    generatedAt = [DateTimeOffset]::UtcNow.ToString("o")
    image = $Image
    imageId = $imageRecord.Id
    repoDigests = @($imageRecord.RepoDigests)
    platform = "$($imageRecord.Os)/$($imageRecord.Architecture)"
    runtimeUser = $imageRecord.Config.User
    sbom = [System.IO.Path]::GetFileName($sbomPath)
    vulnerabilityReport = [System.IO.Path]::GetFileName($allCvesPath)
    fixableCriticalHighReport = [System.IO.Path]::GetFileName($fixableCvesPath)
    gate = "fixable critical/high vulnerabilities must be zero"
} | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText(
    $metadataPath,
    $metadata,
    [System.Text.UTF8Encoding]::new($false)
)

docker scout cves --only-fixed --only-severity critical,high --exit-code --format sarif --output $fixableCvesPath $localImage
$gateExitCode = $LASTEXITCODE
if ($gateExitCode -eq 2) {
    throw "Image security gate failed: '$Image' contains fixable critical/high vulnerabilities. See '$fixableCvesPath'."
}
if ($gateExitCode -ne 0) {
    throw "Docker Scout failed while evaluating fixable critical/high vulnerabilities for '$Image' (exit $gateExitCode)."
}

Write-Host "Container image security gate passed."
Write-Host "Image: $Image"
Write-Host "Evidence: $resolvedOutputDirectory"
Write-Host "Policy: zero fixable critical/high vulnerabilities; all severities remain recorded in SARIF."
