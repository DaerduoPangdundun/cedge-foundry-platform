param(
    [switch]$Force,
    [string]$WindchillHostName = "plm.ptc.com",
    [string]$WindchillIp = "",
    [string]$DatasetDir = "./data/ai_dataset",
    [string]$Image = "foundry-platform-app:local",
    [int]$HostPort = 8790,
    [int]$ContainerPort = 8790,
    [string]$PostgresDatabase = "foundry_platform",
    [string]$PostgresUser = "foundry_platform",
    [string]$PostgresPassword = "",
    [string]$PostgresAppUser = "foundry_platform_app",
    [string]$PostgresAppPassword = "",
    [int]$PostgresHostPort = 5432,
    [int]$RedisHostPort = 6379,
    [int]$MilvusHostPort = 19530,
    [int]$MilvusHealthHostPort = 9091,
    [switch]$KeepHostDatabaseUrl
)

$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$envPath = Join-Path $root ".env"
$dockerEnvPath = Join-Path $root ".env.docker"
$composeEnvPath = Join-Path $root "compose.env"

function Read-DotEnv {
    param([string]$Path)
    $values = @{}
    if (-not (Test-Path -LiteralPath $Path)) {
        return $values
    }
    Get-Content -LiteralPath $Path | ForEach-Object {
        $line = $_.Trim()
        if (-not $line -or $line.StartsWith("#")) {
            return
        }
        $parts = $line.Split("=", 2)
        if ($parts.Count -ne 2) {
            return
        }
        $name = $parts[0].Trim()
        $value = $parts[1].Trim()
        if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        $values[$name] = $value
    }
    return $values
}

function Get-EnvValue {
    param(
        [hashtable]$Values,
        [string]$Name,
        [string]$Fallback = ""
    )
    if ($Values.ContainsKey($Name) -and -not [string]::IsNullOrWhiteSpace([string]$Values[$Name])) {
        return [string]$Values[$Name]
    }
    return $Fallback
}

function Write-Utf8NoBomLines {
    param(
        [string]$Path,
        [string[]]$Lines
    )
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::WriteAllLines($Path, $Lines, $utf8NoBom)
}

function New-RandomSecret {
    $bytes = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $generator.GetBytes($bytes)
    } finally {
        $generator.Dispose()
    }
    return [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
}

function Set-DotEnvValue {
    param(
        [string]$Path,
        [string]$Name,
        [string]$Value
    )
    $lines = if (Test-Path -LiteralPath $Path) { @(Get-Content -LiteralPath $Path) } else { @() }
    $updated = @()
    $replaced = $false
    foreach ($line in $lines) {
        if ($line -match "^$([Regex]::Escape($Name))=") {
            $updated += "$Name=$Value"
            $replaced = $true
        } else {
            $updated += $line
        }
    }
    if (-not $replaced) {
        $updated += "$Name=$Value"
    }
    Write-Utf8NoBomLines -Path $Path -Lines $updated
}

function Resolve-WindchillIp {
    param(
        [hashtable]$Values,
        [string]$HostName,
        [string]$ExplicitIp
    )
    if (-not [string]::IsNullOrWhiteSpace($ExplicitIp)) {
        return $ExplicitIp.Trim()
    }

    $baseUrl = Get-EnvValue $Values "PLATFORM_WINDCHILL_BASE_URL" ""
    if ($baseUrl) {
        try {
            $uri = [Uri]$baseUrl
            if ($uri.Host -match '^\d+\.\d+\.\d+\.\d+$') {
                return $uri.Host
            }
        } catch {
        }
    }

    try {
        $resolved = Resolve-DnsName $HostName -ErrorAction Stop |
            Where-Object { $_.IPAddress -match '^\d+\.\d+\.\d+\.\d+$' } |
            Select-Object -First 1 -ExpandProperty IPAddress
        if ($resolved) {
            return $resolved
        }
    } catch {
    }

    return "127.0.0.1"
}

$current = Read-DotEnv $envPath
$currentCompose = Read-DotEnv $composeEnvPath
$resolvedIp = Resolve-WindchillIp $current $WindchillHostName $WindchillIp
$approvalSecret = Get-EnvValue $current "PLATFORM_APPROVAL_SECRET" ([Guid]::NewGuid().ToString("N"))
$currentBackupEncryptionKey = Get-EnvValue $current "PLATFORM_BACKUP_ENCRYPTION_KEY" ""
$backupEncryptionKey = if ([Text.Encoding]::UTF8.GetByteCount($currentBackupEncryptionKey) -ge 32 -and $currentBackupEncryptionKey -ne "change-this-backup-encryption-key") {
    $currentBackupEncryptionKey
} else {
    New-RandomSecret
}
$authRequired = Get-EnvValue $current "PLATFORM_AUTH_REQUIRED" "true"
$authDevAdminBypass = Get-EnvValue $current "PLATFORM_AUTH_DEV_ADMIN_BYPASS" "false"
$authDevAdminUsername = Get-EnvValue $current "PLATFORM_AUTH_DEV_ADMIN_USERNAME" "admin"
$authDevAdminPassword = Get-EnvValue $current "PLATFORM_AUTH_DEV_ADMIN_PASSWORD" ""
$resolvedPostgresDatabase = Get-EnvValue $currentCompose "PLATFORM_POSTGRES_DB" $PostgresDatabase
$resolvedPostgresUser = Get-EnvValue $currentCompose "PLATFORM_POSTGRES_USER" $PostgresUser
$resolvedPostgresHostPort = [int](Get-EnvValue $currentCompose "PLATFORM_POSTGRES_HOST_PORT" ([string]$PostgresHostPort))
$resolvedPostgresPassword = if (-not [string]::IsNullOrWhiteSpace($PostgresPassword)) {
    $PostgresPassword
} else {
    Get-EnvValue $currentCompose "PLATFORM_POSTGRES_PASSWORD" (New-RandomSecret)
}
$resolvedPostgresAppUser = Get-EnvValue $currentCompose "PLATFORM_POSTGRES_APP_USER" $PostgresAppUser
$resolvedPostgresAppPassword = if (-not [string]::IsNullOrWhiteSpace($PostgresAppPassword)) {
    $PostgresAppPassword
} else {
    Get-EnvValue $currentCompose "PLATFORM_POSTGRES_APP_PASSWORD" (New-RandomSecret)
}
$currentMilvusMinioAccessKey = Get-EnvValue $currentCompose "MILVUS_MINIO_ACCESS_KEY" ""
$currentMilvusMinioSecretKey = Get-EnvValue $currentCompose "MILVUS_MINIO_SECRET_KEY" ""
$resolvedMilvusMinioAccessKey = if ([string]::IsNullOrWhiteSpace($currentMilvusMinioAccessKey) -or $currentMilvusMinioAccessKey -in @("minioadmin", "change-this-access-key")) {
    New-RandomSecret
} else {
    $currentMilvusMinioAccessKey
}
$resolvedMilvusMinioSecretKey = if ([string]::IsNullOrWhiteSpace($currentMilvusMinioSecretKey) -or $currentMilvusMinioSecretKey -in @("minioadmin", "change-this-password", "change-this-strong-secret-key")) {
    New-RandomSecret
} else {
    $currentMilvusMinioSecretKey
}
$currentMapPostgresPassword = Get-EnvValue $currentCompose "PLATFORM_MAP_POSTGRES_PASSWORD" ""
$resolvedMapPostgresPassword = if ([string]::IsNullOrWhiteSpace($currentMapPostgresPassword) -or $currentMapPostgresPassword -in @("foundry_gotham_gis_change_me", "change-this-map-database-password")) {
    New-RandomSecret
} else {
    $currentMapPostgresPassword
}
$currentRedisPassword = Get-EnvValue $currentCompose "PLATFORM_REDIS_PASSWORD" ""
$resolvedRedisPassword = if ([string]::IsNullOrWhiteSpace($currentRedisPassword) -or $currentRedisPassword -in @("change-this-redis-password")) {
    New-RandomSecret
} else {
    $currentRedisPassword
}
$currentNominatimPassword = Get-EnvValue $currentCompose "PLATFORM_NOMINATIM_PASSWORD" (
    Get-EnvValue $current "PLATFORM_NOMINATIM_PASSWORD" ""
)
$resolvedNominatimPassword = if ([string]::IsNullOrWhiteSpace($currentNominatimPassword) -or $currentNominatimPassword -in @("change-this-nominatim-password")) {
    New-RandomSecret
} else {
    $currentNominatimPassword
}
if ($resolvedPostgresAppUser -eq $resolvedPostgresUser) {
    throw "PostgreSQL application role must differ from the migration/bootstrap role."
}

if ($Force -or -not (Test-Path -LiteralPath $dockerEnvPath)) {
    $dockerEnv = @(
        "PLATFORM_WINDCHILL_BASE_URL=http://$WindchillHostName/Windchill",
        "PLATFORM_WINDCHILL_USERNAME=$(Get-EnvValue $current 'PLATFORM_WINDCHILL_USERNAME' 'wcadmin')",
        "PLATFORM_WINDCHILL_PASSWORD=$(Get-EnvValue $current 'PLATFORM_WINDCHILL_PASSWORD')",
        "PLATFORM_WINDCHILL_TIMEOUT=$(Get-EnvValue $current 'PLATFORM_WINDCHILL_TIMEOUT' '30')",
        "PLATFORM_WINDCHILL_PAGE_SIZE=$(Get-EnvValue $current 'PLATFORM_WINDCHILL_PAGE_SIZE' '25')",
        "",
        "PLATFORM_APPROVAL_SECRET=$approvalSecret",
        "PLATFORM_ENABLE_REAL_WRITES=false",
        "PLATFORM_CAPA_CREATION_ROUTE=$(Get-EnvValue $current 'PLATFORM_CAPA_CREATION_ROUTE' 'document_package')",
        "PLATFORM_CAPA_FORM_URL=",
        "PLATFORM_CAPA_CONTEXT_MAP=$(Get-EnvValue $current 'PLATFORM_CAPA_CONTEXT_MAP' 'quality_demo=>Foundry Robotics Platform')"
    )
    Write-Utf8NoBomLines -Path $dockerEnvPath -Lines $dockerEnv
    Write-Host "wrote .env.docker"
} else {
    Write-Host ".env.docker exists; use -Force to overwrite"
}
Set-DotEnvValue $dockerEnvPath "PLATFORM_AUTH_REQUIRED" $authRequired
Set-DotEnvValue $dockerEnvPath "PLATFORM_AUTH_DEV_ADMIN_BYPASS" $authDevAdminBypass
Set-DotEnvValue $dockerEnvPath "PLATFORM_AUTH_DEV_ADMIN_USERNAME" $authDevAdminUsername
Set-DotEnvValue $dockerEnvPath "PLATFORM_AUTH_DEV_ADMIN_PASSWORD" $authDevAdminPassword
Set-DotEnvValue $envPath "PLATFORM_BACKUP_ENCRYPTION_KEY" $backupEncryptionKey

if ($Force -or -not (Test-Path -LiteralPath $composeEnvPath)) {
    $composeEnv = @(
        "PLATFORM_IMAGE=$Image",
        "PLATFORM_HOST_PORT=$HostPort",
        "PLATFORM_CONTAINER_PORT=$ContainerPort",
        "PLATFORM_HOST_DATASET_DIR=$DatasetDir",
        "PLATFORM_MODEL_RUNTIME_IMAGE=foundry-platform-model-runtime:local",
        "PLATFORM_MODEL_RUNTIME_HOST_PORT=8801",
        "MODEL_RUNTIME_FRAMEWORKS=sklearn,onnx",
        "MILVUS_IMAGE=milvusdb/milvus:v2.6.17@sha256:37ce939f2afdb6df217c33765c8468c963e42ac76433bf5a6be073d63d78caab",
        "MILVUS_ADDRESS=milvus-standalone:19530",
        "MILVUS_HEALTH_URL=http://milvus-standalone:9091/healthz",
        "MILVUS_MODE=standalone",
        "MILVUS_DEFAULT_DATABASE=default",
        "MILVUS_HOST_PORT=$MilvusHostPort",
        "MILVUS_HEALTH_HOST_PORT=$MilvusHealthHostPort",
        "MILVUS_MINIO_ACCESS_KEY=$resolvedMilvusMinioAccessKey",
        "MILVUS_MINIO_SECRET_KEY=$resolvedMilvusMinioSecretKey",
        "PLATFORM_MAP_POSTGRES_PASSWORD=$resolvedMapPostgresPassword",
        "PLATFORM_NOMINATIM_PASSWORD=$resolvedNominatimPassword",
        "PLATFORM_WINDCHILL_HOST_IP=$resolvedIp",
        "PLATFORM_POSTGRES_DB=$resolvedPostgresDatabase",
        "PLATFORM_POSTGRES_USER=$resolvedPostgresUser",
        "PLATFORM_POSTGRES_PASSWORD=$resolvedPostgresPassword",
        "PLATFORM_POSTGRES_APP_USER=$resolvedPostgresAppUser",
        "PLATFORM_POSTGRES_APP_PASSWORD=$resolvedPostgresAppPassword",
        "PLATFORM_POSTGRES_HOST_PORT=$resolvedPostgresHostPort",
        "PLATFORM_REDIS_HOST_PORT=$RedisHostPort",
        "PLATFORM_REDIS_PASSWORD=$resolvedRedisPassword",
        "",
        "# Optional: use an external PostgreSQL instead of the bundled compose database.",
        "# If set, foundry-platform-app uses this URL while the postgres service still starts unless removed from compose.",
        "# Set both URLs when using an external PostgreSQL; runtime credentials must not own schema objects.",
        "# PLATFORM_DATABASE_URL=postgresql://foundry_platform_app:change-this-password@postgres:5432/foundry_platform",
        "# PLATFORM_MIGRATION_DATABASE_URL=postgresql://foundry_migrator:change-this-password@postgres:5432/foundry_platform"
    )
    Write-Utf8NoBomLines -Path $composeEnvPath -Lines $composeEnv
    Write-Host "wrote compose.env"
} else {
    Set-DotEnvValue $composeEnvPath "PLATFORM_POSTGRES_APP_USER" $resolvedPostgresAppUser
    Set-DotEnvValue $composeEnvPath "PLATFORM_POSTGRES_APP_PASSWORD" $resolvedPostgresAppPassword
    Set-DotEnvValue $composeEnvPath "MILVUS_MINIO_ACCESS_KEY" $resolvedMilvusMinioAccessKey
    Set-DotEnvValue $composeEnvPath "MILVUS_MINIO_SECRET_KEY" $resolvedMilvusMinioSecretKey
    Set-DotEnvValue $composeEnvPath "PLATFORM_MAP_POSTGRES_PASSWORD" $resolvedMapPostgresPassword
    Set-DotEnvValue $composeEnvPath "PLATFORM_NOMINATIM_PASSWORD" $resolvedNominatimPassword
    Set-DotEnvValue $composeEnvPath "PLATFORM_REDIS_PASSWORD" $resolvedRedisPassword
    Write-Host "compose.env exists; use -Force to overwrite"
}

Set-DotEnvValue $envPath "PLATFORM_NOMINATIM_PASSWORD" $resolvedNominatimPassword
$encodedRedisPassword = [Uri]::EscapeDataString($resolvedRedisPassword)
Set-DotEnvValue $envPath "PLATFORM_REDIS_URL" "redis://:${encodedRedisPassword}@127.0.0.1:${RedisHostPort}/0"

if (-not $KeepHostDatabaseUrl) {
    $encodedPostgresUser = [Uri]::EscapeDataString($resolvedPostgresUser)
    $encodedPostgresPassword = [Uri]::EscapeDataString($resolvedPostgresPassword)
    $encodedPostgresAppUser = [Uri]::EscapeDataString($resolvedPostgresAppUser)
    $encodedPostgresAppPassword = [Uri]::EscapeDataString($resolvedPostgresAppPassword)
    Set-DotEnvValue $envPath "FOUNDRY_MIGRATION_DATABASE_URL" "postgresql://${encodedPostgresUser}:${encodedPostgresPassword}@127.0.0.1:${resolvedPostgresHostPort}/${resolvedPostgresDatabase}"
    Set-DotEnvValue $envPath "FOUNDRY_DATABASE_URL" "postgresql://${encodedPostgresAppUser}:${encodedPostgresAppPassword}@127.0.0.1:${resolvedPostgresHostPort}/${resolvedPostgresDatabase}"
    Set-DotEnvValue $envPath "PLATFORM_POSTGRES_APP_USER" $resolvedPostgresAppUser
    Set-DotEnvValue $envPath "PLATFORM_POSTGRES_APP_PASSWORD" $resolvedPostgresAppPassword
    Write-Host "aligned .env migration and least-privilege runtime database URLs with bundled compose PostgreSQL"
}

& (Join-Path $PSScriptRoot "protect_local_secret_files.ps1") -Paths @(".env", ".env.docker", "compose.env") -RequireAll
$protectSucceeded = $?
if (-not $protectSucceeded) {
    throw "Failed to protect local secret files."
}
& (Join-Path $PSScriptRoot "stage_docker_secrets.ps1") -EnvFile $composeEnvPath
$stageSucceeded = $?
if (-not $stageSucceeded) {
    throw "Failed to stage Docker runtime secrets."
}

Write-Host "default Windchill URL: http://$WindchillHostName/Windchill"
Write-Host "container host mapping: $WindchillHostName -> $resolvedIp"
Write-Host "dataset mount: $DatasetDir -> /data/ai_dataset"
Write-Host "bundled PostgreSQL: postgres:5432 -> localhost:$resolvedPostgresHostPort"
Write-Host "bundled Redis: redis:6379 -> localhost:$RedisHostPort"
Write-Host "bundled Milvus: milvus-standalone:19530 -> localhost:$MilvusHostPort"
Write-Host "start command: docker compose --env-file compose.env up -d --build"
