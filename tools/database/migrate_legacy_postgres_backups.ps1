param(
    [switch]$Apply,
    [string]$Directory = "backups/postgres"
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$backupDirectory = [IO.Path]::GetFullPath((Join-Path $root $Directory))
if (-not $backupDirectory.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Legacy backup migration directory must stay inside the application root."
}

function Import-BackupEncryptionKey {
    if ([string]::IsNullOrWhiteSpace($env:PLATFORM_BACKUP_ENCRYPTION_KEY)) {
        $envFile = Join-Path $root ".env"
        if (Test-Path -LiteralPath $envFile) {
            $line = Get-Content -LiteralPath $envFile | Where-Object { $_ -match '^\s*PLATFORM_BACKUP_ENCRYPTION_KEY=' } | Select-Object -Last 1
            if ($line) {
                $value = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
                if ($value) { $env:PLATFORM_BACKUP_ENCRYPTION_KEY = $value }
            }
        }
    }
    if ([Text.Encoding]::UTF8.GetByteCount([string]$env:PLATFORM_BACKUP_ENCRYPTION_KEY) -lt 32) {
        throw "PLATFORM_BACKUP_ENCRYPTION_KEY must contain at least 32 bytes."
    }
}

Import-BackupEncryptionKey
if (-not (Test-Path -LiteralPath $backupDirectory)) {
    throw "Backup directory does not exist: $backupDirectory"
}

$legacy = @(Get-ChildItem -LiteralPath $backupDirectory -File |
    Where-Object { $_.Name -match '^foundry_platform-.*\.dump$' } |
    Sort-Object LastWriteTimeUtc)
$results = @()

foreach ($backup in $legacy) {
    $encryptedPath = "$($backup.FullName).enc"
    $record = [ordered]@{
        source = $backup.Name
        encrypted = [IO.Path]::GetFileName($encryptedPath)
        bytes = $backup.Length
        applied = [bool]$Apply
        migrated = $false
    }
    if (-not $Apply) {
        $results += $record
        continue
    }
    if (Test-Path -LiteralPath $encryptedPath) {
        throw "Refusing to overwrite existing encrypted backup $encryptedPath"
    }

    $temporaryPlaintext = Join-Path ([IO.Path]::GetTempPath()) "foundry-platform-backup-migration-$([Guid]::NewGuid().ToString('N')).dump"
    try {
        $sourceHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $backup.FullName).Hash.ToUpperInvariant()
        node tools/database/platform_backup_crypto.mjs encrypt --input $backup.FullName --output $encryptedPath | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Encrypting legacy backup $($backup.Name) failed." }
        node tools/database/platform_backup_crypto.mjs decrypt --input $encryptedPath --output $temporaryPlaintext | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Validating encrypted backup $($backup.Name) failed." }
        $roundTripHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $temporaryPlaintext).Hash.ToUpperInvariant()
        if ($roundTripHash -ne $sourceHash) {
            throw "Encrypted backup round-trip hash mismatch for $($backup.Name)."
        }

        $encryptedFile = Get-Item -LiteralPath $encryptedPath
        $encryptedFile.LastWriteTimeUtc = $backup.LastWriteTimeUtc
        $encryptedHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $encryptedPath).Hash.ToUpperInvariant()
        $manifestTimestamp = Get-Date -Format "yyyyMMddHHmmssfffffff"
        $manifestPath = Join-Path $backupDirectory "backup-manifest-migrated-$manifestTimestamp.json"
        $relativePath = $encryptedFile.FullName.Replace("$root\", "").Replace("\", "/")
        [ordered]@{
            kind = "platform_postgres_backup_manifest"
            createdAt = $backup.LastWriteTimeUtc.ToString("o")
            migratedAt = (Get-Date).ToUniversalTime().ToString("o")
            filename = $encryptedFile.Name
            relativePath = $relativePath
            bytes = $encryptedFile.Length
            sha256 = $encryptedHash
            plaintextSha256 = $sourceHash
            encrypted = $true
            encryptionFormat = "foundry-platform-backup-v1"
            cipher = "aes-256-gcm"
            kdf = "scrypt"
            sourceFilename = $backup.Name
        } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding utf8

        Remove-Item -LiteralPath $backup.FullName -Force
        $record.migrated = $true
        $record.sourceSha256 = $sourceHash
        $record.encryptedSha256 = $encryptedHash
        $record.manifest = [IO.Path]::GetFileName($manifestPath)
    } catch {
        Remove-Item -LiteralPath $encryptedPath -Force -ErrorAction SilentlyContinue
        throw
    } finally {
        Remove-Item -LiteralPath $temporaryPlaintext -Force -ErrorAction SilentlyContinue
    }
    $results += $record
}

[ordered]@{
    kind = "platform_postgres_legacy_backup_migration"
    generatedAt = (Get-Date).ToUniversalTime().ToString("o")
    applied = [bool]$Apply
    legacyCount = $legacy.Count
    migratedCount = @($results | Where-Object { $_.migrated }).Count
    backups = $results
} | ConvertTo-Json -Depth 5
