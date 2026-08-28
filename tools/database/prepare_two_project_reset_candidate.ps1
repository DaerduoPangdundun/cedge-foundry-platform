param(
    [Parameter(Mandatory = $true)]
    [string]$BackupPath
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $root

if ([string]::IsNullOrWhiteSpace($env:PLATFORM_BACKUP_ENCRYPTION_KEY)) {
    $envFile = Join-Path $root ".env"
    if (Test-Path -LiteralPath $envFile) {
        $line = Get-Content -LiteralPath $envFile |
            Where-Object { $_ -match '^\s*PLATFORM_BACKUP_ENCRYPTION_KEY=' } |
            Select-Object -Last 1
        if ($line) {
            $value = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
            if ($value) { $env:PLATFORM_BACKUP_ENCRYPTION_KEY = $value }
        }
    }
}
if ([Text.Encoding]::UTF8.GetByteCount([string]$env:PLATFORM_BACKUP_ENCRYPTION_KEY) -lt 32) {
    throw "PLATFORM_BACKUP_ENCRYPTION_KEY must contain at least 32 bytes."
}

$backup = (Resolve-Path $BackupPath).Path
if (-not $backup.EndsWith(".dump.enc", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Two-project reset candidate requires an encrypted custom-format backup."
}

$suffix = Get-Date -Format "yyyyMMddHHmmss"
$container = "foundry-postgres-two-project-candidate-$suffix"
$volume = "foundry-postgres-two-project-candidate-$suffix"
$tempDump = Join-Path ([IO.Path]::GetTempPath()) "foundry-two-project-candidate-$suffix.dump"
$image = (docker inspect --format '{{.Config.Image}}' foundry-platform-postgres).Trim()
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($image)) {
    throw "Unable to determine the current PostgreSQL image."
}

try {
    node tools/database/platform_backup_crypto.mjs decrypt --input $backup --output $tempDump | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Backup decryption failed." }

    docker volume create --label "foundry.platform.purpose=two-project-reset-candidate" $volume | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Candidate volume creation failed." }

    $candidatePassword = [Guid]::NewGuid().ToString("N")
    docker run --detach --name $container `
        --label "foundry.platform.purpose=two-project-reset-candidate" `
        --network none `
        --mount "type=volume,source=$volume,target=/var/lib/postgresql" `
        -e "POSTGRES_USER=foundry_candidate" `
        -e "POSTGRES_PASSWORD=$candidatePassword" `
        -e "POSTGRES_DB=foundry_candidate" `
        $image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Candidate container start failed." }

    $ready = $false
    for ($attempt = 0; $attempt -lt 90; $attempt += 1) {
        docker exec $container pg_isready -U foundry_candidate -d foundry_candidate 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw "Candidate PostgreSQL did not become ready." }

    $initialized = $false
    for ($attempt = 0; $attempt -lt 90; $attempt += 1) {
        $previousErrorAction = $ErrorActionPreference
        $ErrorActionPreference = "SilentlyContinue"
        $logs = docker logs $container 2>&1
        $ErrorActionPreference = $previousErrorAction
        if ($logs -match "PostgreSQL init process complete") { $initialized = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $initialized) { throw "Candidate PostgreSQL initialization did not complete." }

    docker exec $container psql -v ON_ERROR_STOP=1 -U foundry_candidate -d postgres `
        -c "create database foundry_two_project template template0" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Candidate database creation failed." }

    docker cp $tempDump "${container}:/tmp/source.dump" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Copying the candidate dump failed." }
    docker exec $container pg_restore -U foundry_candidate -d foundry_two_project `
        --no-owner --no-acl --exit-on-error /tmp/source.dump | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Candidate restore failed." }
    docker exec $container rm -f /tmp/source.dump | Out-Null

    $tables = (docker exec $container psql -v ON_ERROR_STOP=1 -U foundry_candidate -d foundry_two_project `
        -Atc "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'").Trim()
    $networkMode = (docker inspect --format '{{.HostConfig.NetworkMode}}' $container).Trim()
    $ports = (docker inspect --format '{{json .HostConfig.PortBindings}}' $container).Trim()
    if ($networkMode -ne "none" -or $ports -ne "{}") {
        throw "Candidate isolation check failed: network=$networkMode ports=$ports"
    }

    Write-Host "candidate_container=$container"
    Write-Host "candidate_volume=$volume"
    Write-Host "application_tables=$tables"
    Write-Host "network_mode=$networkMode"
    Write-Host "published_ports=0"
} finally {
    Remove-Item -LiteralPath $tempDump -Force -ErrorAction SilentlyContinue
}
