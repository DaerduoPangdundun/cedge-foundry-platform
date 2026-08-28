param(
    [ValidateSet("FullDocker", "Development")]
    [string]$Mode = "FullDocker",
    [string]$BaseUrl = "http://127.0.0.1:8790",
    [string]$FrontendUrl = "http://127.0.0.1:5174"
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $root

if (-not (Test-Path -LiteralPath (Join-Path $root "compose.env"))) {
    throw "compose.env is missing. Run npm run docker:init first."
}

function Container-State {
    param([string]$Name)
    $value = docker inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' $Name 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $value) {
        throw "Required container $Name is missing."
    }
    return $value.Trim()
}

$requiredContainers = @(
    "foundry-platform-postgres",
    "foundry-platform-redis",
    "foundry-platform-milvus",
    "foundry-platform-milvus-minio",
    "foundry-platform-milvus-etcd"
)

if ($Mode -eq "FullDocker") {
    $requiredContainers = @("foundry-platform-app") + $requiredContainers
}

foreach ($container in $requiredContainers) {
    $state = Container-State $container
    Write-Host "$container $state"
    if ($state -ne "running|healthy") {
        throw "$container is not healthy: $state"
    }
}

$secretExpectations = @{
    "foundry-platform-postgres" = @{
        forbiddenEnv = @("POSTGRES_PASSWORD")
        mounts = @("/run/secrets/platform_postgres_password")
    }
    "foundry-platform-redis" = @{
        forbiddenEnv = @("REDIS_PASSWORD", "REDISCLI_AUTH")
        mounts = @("/run/secrets/platform_redis_config", "/run/secrets/platform_redis_password")
    }
    "foundry-platform-milvus-minio" = @{
        forbiddenEnv = @("MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD")
        mounts = @("/run/secrets/milvus_minio_access_key", "/run/secrets/milvus_minio_secret_key")
    }
    "foundry-platform-milvus" = @{
        forbiddenEnv = @("MINIO_ACCESS_KEY_ID", "MINIO_SECRET_ACCESS_KEY")
        mounts = @("/run/secrets/milvus_minio_access_key", "/run/secrets/milvus_minio_secret_key")
    }
}
$optionalSecretExpectations = @{
    "foundry-platform-map-postgis" = @{
        forbiddenEnv = @("POSTGRES_PASSWORD")
        mounts = @("/run/secrets/platform_map_postgres_password")
    }
    "foundry-platform-martin" = @{
        forbiddenEnv = @("MARTIN_DATABASE_URL", "MARTIN_OBJECT_DATABASE_URL")
        mounts = @(
            "/run/secrets/platform_martin_database_url",
            "/run/secrets/platform_martin_object_database_url"
        )
    }
}
foreach ($container in $optionalSecretExpectations.Keys) {
    $present = docker ps -a --filter "name=^/$container$" --format "{{.Names}}" |
        Select-Object -First 1
    if ($present) {
        $secretExpectations[$container] = $optionalSecretExpectations[$container]
    }
}
if ($Mode -eq "FullDocker") {
    $appSecretEnvNames = @(
        Get-Content -LiteralPath (Join-Path $root ".env.docker") -Encoding UTF8 |
            ForEach-Object {
                if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=' -and $Matches[1] -match '(?:PASSWORD|SECRET|TOKEN|API_KEY|DATABASE_URL|REDIS_URL|CREDENTIAL|PRIVATE_KEY)') {
                    $Matches[1]
                }
            }
    )
    $secretExpectations["foundry-platform-app"] = @{
        forbiddenEnv = @(
            "FOUNDRY_DATABASE_URL",
            "DATABASE_URL",
            "PLATFORM_REDIS_URL",
            "PLATFORM_NOTEPAD_COLLABORATION_SECRET",
            "DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON"
        ) + $appSecretEnvNames
        mounts = @("/run/secrets/platform_app_env", "/run/secrets/platform_app_runtime_env")
    }
}
$dbMigrateContainer = docker ps -a --filter "name=^/foundry-platform-db-migrate$" --format "{{.Names}}" |
    Select-Object -First 1
if ($dbMigrateContainer) {
    $dbMigrateDetails = @((docker inspect $dbMigrateContainer | Out-String) | ConvertFrom-Json)[0]
    if (-not ($dbMigrateDetails.Mounts | Where-Object {
        $_.Destination -eq "/run/secrets/platform_postgres_app_password" -and -not $_.RW
    })) {
        throw "$dbMigrateContainer is missing read-only secret mount /run/secrets/platform_postgres_app_password."
    }
    Write-Host "$dbMigrateContainer file-secret contract valid"
}
$stagedSecretDir = Join-Path $root ".platform\docker-secrets"
$secretSourceFiles = @(
    Get-ChildItem -LiteralPath $stagedSecretDir -File
    Get-Item -LiteralPath (Join-Path $root ".env.docker")
)
$stagedSecretValues = @($secretSourceFiles | ForEach-Object {
    $rawSecretFile = [IO.File]::ReadAllText($_.FullName)
    if ($rawSecretFile.Length -ge 16) {
        $rawSecretFile
    }
    foreach ($secretLine in ($rawSecretFile -split "\r?\n")) {
        if ($secretLine -match '^\s*[A-Za-z_][A-Za-z0-9_]*=(.*)$') {
            $candidate = $Matches[1].Trim()
            if ($candidate.Length -ge 2 -and $candidate.StartsWith('"') -and $candidate.EndsWith('"')) {
                $candidate = $candidate.Substring(1, $candidate.Length - 2)
            }
            if ($candidate.Length -ge 16) {
                $candidate
            }
        }
    }
} | Sort-Object -Unique)
foreach ($container in $secretExpectations.Keys) {
    $rawInspect = docker inspect $container | Out-String
    if ($LASTEXITCODE -ne 0) {
        throw "Cannot inspect file-secret contract for $container."
    }
    $details = @($rawInspect | ConvertFrom-Json)[0]
    $environmentNames = @($details.Config.Env | ForEach-Object { ($_ -split "=", 2)[0] })
    foreach ($forbiddenName in $secretExpectations[$container].forbiddenEnv) {
        if ($environmentNames -contains $forbiddenName) {
            throw "$container exposes $forbiddenName through Docker's persisted environment."
        }
    }
    foreach ($destination in $secretExpectations[$container].mounts) {
        if (-not ($details.Mounts | Where-Object { $_.Destination -eq $destination -and -not $_.RW })) {
            throw "$container is missing read-only secret mount $destination."
        }
    }
    foreach ($secretValue in $stagedSecretValues) {
        if ($rawInspect.Contains($secretValue)) {
            throw "$container inspect payload contains staged secret material."
        }
    }
    Write-Host "$container file-secret contract valid"
}

$postgresMounts = @((docker inspect --format '{{json .Mounts}}' foundry-platform-postgres) | ConvertFrom-Json)
if (-not ($postgresMounts | Where-Object { $_.Destination -eq "/var/lib/postgresql" -and $_.Type -eq "volume" })) {
    throw "PostgreSQL is not using a named volume mounted at /var/lib/postgresql."
}

$expectedDatabaseHost = "127.0.0.1"
if ($Mode -eq "FullDocker") {
    $appMounts = @((docker inspect --format '{{json .Mounts}}' foundry-platform-app) | ConvertFrom-Json)
    foreach ($destination in "/app/.platform", "/app/.foundry") {
        if (-not ($appMounts | Where-Object { $_.Destination -eq $destination -and $_.Type -eq "volume" })) {
            throw "Application runtime state mount is missing: $destination"
        }
    }

    $expectedDatabaseHost = "postgres"
} else {
    $appContainer = docker ps -a --filter "name=^/foundry-platform-app$" --format "{{.Names}}" |
        Select-Object -First 1
    if (-not $appContainer) {
        Write-Host "foundry-platform-app missing (accepted in development mode)"
    } else {
        $appState = Container-State "foundry-platform-app"
        Write-Host "foundry-platform-app $appState (expected stopped in development mode)"
        if ($appState -like "running|*") {
            throw "foundry-platform-app must be stopped while the host API owns port 8790."
        }
    }
}

docker exec foundry-platform-postgres pg_isready -U foundry_platform -d foundry_platform | Write-Host
if ($LASTEXITCODE -ne 0) {
    throw "Compose PostgreSQL readiness failed."
}

$health = Invoke-RestMethod -Uri "$BaseUrl/api/health" -TimeoutSec 10
if (-not $health.ok `
    -or $health.persistence.state -ne "ready" `
    -or $health.persistence.host -ne $expectedDatabaseHost `
    -or $health.persistence.database -ne "foundry_platform" `
    -or $health.persistence.user -ne "foundry_platform_app") {
    throw "Application health does not confirm PostgreSQL readiness for $Mode mode."
}
Write-Host "application database $($health.persistence.host):5432/$($health.persistence.database) user=$($health.persistence.user)"

if ($Mode -eq "Development") {
    $frontend = Invoke-WebRequest -Uri $FrontendUrl -Method Head -TimeoutSec 10 -UseBasicParsing
    if ($frontend.StatusCode -lt 200 -or $frontend.StatusCode -ge 400) {
        throw "Vite frontend is not ready at $FrontendUrl."
    }
}

Write-Host "Foundry $Mode runtime is healthy and storage ownership is valid."
