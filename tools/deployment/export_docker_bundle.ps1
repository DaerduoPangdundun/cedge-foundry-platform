param(
    [string]$Image = "foundry-platform-app:local",
    [string]$OutputDir = "",
    [switch]$Build,
    [switch]$ForceDefaults,
    [switch]$IncludeSecrets
)

$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $root ".platform\docker-bundle"
}

if ($ForceDefaults -or -not (Test-Path -LiteralPath (Join-Path $root ".env.docker")) -or -not (Test-Path -LiteralPath (Join-Path $root "compose.env"))) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "tools\deployment\init_docker_defaults.ps1") -Force:$ForceDefaults
}

if ($Build) {
    docker build -t $Image .
} else {
    docker image inspect $Image *> $null
    if ($LASTEXITCODE -ne 0) {
        docker build -t $Image .
    }
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

$tarPath = Join-Path $OutputDir "foundry-platform-app-local.tar"
docker save $Image -o $tarPath

Copy-Item -LiteralPath (Join-Path $root "compose.runtime.yaml") -Destination (Join-Path $OutputDir "compose.runtime.yaml") -Force
if ($IncludeSecrets) {
    & (Join-Path $root "tools\deployment\stage_docker_secrets.ps1") -EnvFile (Join-Path $root "compose.env")
    $stageSucceeded = $?
    if (-not $stageSucceeded) {
        throw "Failed to stage source Docker secrets."
    }
    Copy-Item -LiteralPath (Join-Path $root ".env.docker") -Destination (Join-Path $OutputDir ".env.docker") -Force
    Copy-Item -LiteralPath (Join-Path $root "compose.env") -Destination (Join-Path $OutputDir "compose.env") -Force
    $sourceSecretDir = Join-Path $root ".platform\docker-secrets"
    $targetSecretDir = Join-Path $OutputDir ".platform\docker-secrets"
    New-Item -ItemType Directory -Force -Path $targetSecretDir | Out-Null
    $sourceSecretFiles = @(Get-ChildItem -LiteralPath $sourceSecretDir -File)
    $expectedSecretFileCount = if ($sourceSecretFiles.Name -contains "platform_pgbackrest_cipher_pass") { 13 } else { 10 }
    if ($sourceSecretFiles.Count -ne $expectedSecretFileCount) {
        throw "Expected staged Docker secret file count $expectedSecretFileCount, found $($sourceSecretFiles.Count)."
    }
    foreach ($sourceSecretFile in $sourceSecretFiles) {
        Copy-Item -LiteralPath $sourceSecretFile.FullName -Destination (Join-Path $targetSecretDir $sourceSecretFile.Name) -Force
    }
    $exportedSecretPaths = @($sourceSecretFiles | ForEach-Object { Join-Path $targetSecretDir $_.Name })
    $protectedExportPaths = @((Join-Path $OutputDir ".env.docker"), (Join-Path $OutputDir "compose.env")) + $exportedSecretPaths
    & (Join-Path $root "tools\deployment\protect_local_secret_files.ps1") `
        -AllowedRoot $OutputDir `
        -Paths $protectedExportPaths `
        -RequireAll
    $protectSucceeded = $?
    if (-not $protectSucceeded) {
        throw "Failed to protect exported deployment secrets."
    }
} else {
    Copy-Item -LiteralPath (Join-Path $root ".env.docker.example") -Destination (Join-Path $OutputDir ".env.docker") -Force
    Copy-Item -LiteralPath (Join-Path $root "compose.env.example") -Destination (Join-Path $OutputDir "compose.env") -Force
}
Copy-Item -LiteralPath (Join-Path $root "docs\docker.md") -Destination (Join-Path $OutputDir "docker.md") -Force

$readme = @"
Foundry Platform Docker runtime bundle

Files:
- foundry-platform-app-local.tar
- compose.runtime.yaml
- .env.docker
- compose.env
- docker.md

This bundle uses redacted example env files by default. Re-run with -IncludeSecrets
only when the output directory is inside the deployment boundary. The redacted
default intentionally omits .platform/docker-secrets and cannot start until the
required secret files are provisioned. -IncludeSecrets stages those files
and protects them with a current-user-only ACL.

Target server commands:

docker load -i foundry-platform-app-local.tar
docker compose --env-file compose.env -f compose.runtime.yaml up -d
docker compose --env-file compose.env -f compose.runtime.yaml ps
curl http://127.0.0.1:8790/api/health

If the copied Windchill VM gets a new IP, edit compose.env:

PLATFORM_WINDCHILL_HOST_IP=<new VM IP>

Do not commit or share .env.docker outside the deployment boundary if this bundle was created with -IncludeSecrets.
"@

Set-Content -LiteralPath (Join-Path $OutputDir "README_DEPLOY.txt") -Value $readme -Encoding UTF8

Get-ChildItem -LiteralPath $OutputDir | Select-Object Name, Length, LastWriteTime | Format-Table -AutoSize
