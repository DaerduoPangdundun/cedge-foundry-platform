param(
    [string]$EnvFile = "compose.env",
    [string]$OutputDir = ".platform/docker-secrets"
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$resolvedEnvFile = if ([IO.Path]::IsPathRooted($EnvFile)) { [IO.Path]::GetFullPath($EnvFile) } else { [IO.Path]::GetFullPath((Join-Path $root $EnvFile)) }
$resolvedOutputDir = if ([IO.Path]::IsPathRooted($OutputDir)) { [IO.Path]::GetFullPath($OutputDir) } else { [IO.Path]::GetFullPath((Join-Path $root $OutputDir)) }

& node (Join-Path $PSScriptRoot "stage_docker_secrets.mjs") --env-file $resolvedEnvFile --output-dir $resolvedOutputDir
if ($LASTEXITCODE -ne 0) {
    throw "Failed to stage Docker secret files."
}

$secretNames = @(
    "platform_postgres_password",
    "platform_postgres_app_password",
    "platform_map_postgres_password",
    "platform_redis_password",
    "platform_redis.conf",
    "milvus_minio_access_key",
    "milvus_minio_secret_key",
    "platform_martin_database_url",
    "platform_martin_object_database_url",
    "platform_app_runtime.env"
)
$optionalPitrSecretNames = @(
    "platform_pgbackrest_s3_key",
    "platform_pgbackrest_s3_key_secret",
    "platform_pgbackrest_cipher_pass"
)
$presentPitrSecretNames = @($optionalPitrSecretNames | Where-Object { Test-Path -LiteralPath (Join-Path $resolvedOutputDir $_) })
if ($presentPitrSecretNames.Count -ne 0 -and $presentPitrSecretNames.Count -ne $optionalPitrSecretNames.Count) {
    throw "PITR Docker secrets must be staged as a complete set."
}
$secretNames = @($secretNames) + $presentPitrSecretNames
$secretPaths = @($secretNames | ForEach-Object { Join-Path $resolvedOutputDir $_ })
& (Join-Path $PSScriptRoot "protect_local_secret_files.ps1") -AllowedRoot $resolvedOutputDir -Paths $secretPaths -RequireAll
$protectSucceeded = $?
if (-not $protectSucceeded) {
    throw "Failed to protect staged Docker secret files."
}
