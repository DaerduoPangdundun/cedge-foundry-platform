param(
    [ValidateSet("Platform", "Map")]
    [string]$Target = "Platform",
    [string]$BackupPath = "",
    [switch]$FullReconciliation
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $root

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
        throw "PLATFORM_BACKUP_ENCRYPTION_KEY must contain at least 32 bytes. Run npm run docker:init or configure it in the restore environment."
    }
}

$targetConfig = if ($Target -eq "Map") {
    [ordered]@{
        container = "foundry-platform-map-postgis"
        database = "foundry_gotham_gis"
        user = "foundry_gotham_gis"
        directory = "backups/map-postgres"
        filenamePattern = '^foundry_map_postgres-.*\.dump(?:\.enc)?$'
        backupCommand = "npm run docker:backup:map"
        evidenceKind = "foundry_map_postgres_restore_verification"
    }
} else {
    [ordered]@{
        container = "foundry-platform-postgres"
        database = "foundry_platform"
        user = "foundry_platform"
        directory = "backups/postgres"
        filenamePattern = '^foundry_platform-.*\.dump(?:\.enc)?$'
        backupCommand = "npm run docker:backup"
        evidenceKind = "foundry_postgres_restore_verification"
    }
}
$sourceContainer = [string]$targetConfig.container

if ([string]::IsNullOrWhiteSpace($BackupPath)) {
    $backup = Get-ChildItem -LiteralPath (Join-Path $root $targetConfig.directory) -File |
        Where-Object { $_.Name -match $targetConfig.filenamePattern } |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    if ($null -eq $backup) {
        throw "No PostgreSQL backup was found under $($targetConfig.directory). Run $($targetConfig.backupCommand) first."
    }
} else {
    $candidate = if ([System.IO.Path]::IsPathRooted($BackupPath)) { $BackupPath } else { Join-Path $root $BackupPath }
    $backup = Get-Item -LiteralPath $candidate
}
if ($backup.Name -notmatch '\.dump(?:\.enc)?$') {
    throw "Restore verification requires a custom-format .dump or encrypted .dump.enc backup."
}
$encryptedBackup = $backup.Name.EndsWith(".dump.enc", [StringComparison]::OrdinalIgnoreCase)
$hash = Get-FileHash -Algorithm SHA256 -LiteralPath $backup.FullName

function Read-MatchingBackupManifest {
    $manifestNames = @(Get-ChildItem -LiteralPath $backup.DirectoryName -File |
        Where-Object { $_.Name -match '^backup-manifest-.*\.json$' } |
        Sort-Object LastWriteTimeUtc -Descending)
    if ($manifestNames.Count -gt 1000) { throw "Too many PostgreSQL backup manifests to verify safely." }
    $matches = @()
    foreach ($manifestFile in $manifestNames) {
        try {
            $manifest = Get-Content -LiteralPath $manifestFile.FullName -Raw | ConvertFrom-Json
            if ($manifest.filename -eq $backup.Name -and [string]$manifest.sha256 -ieq $hash.Hash) {
                $matches += [ordered]@{ path = $manifestFile.FullName; value = $manifest }
            }
        } catch {
            # Malformed manifests are ignored; an exact unique match remains mandatory below.
        }
    }
    if ($matches.Count -ne 1) {
        throw "Restore verification requires exactly one manifest matching the backup filename and actual SHA-256."
    }
    return $matches[0]
}

$manifestRecord = Read-MatchingBackupManifest
$manifest = $manifestRecord.value
if ($manifest.encrypted -ne $true -or $manifest.encryptionFormat -ne "foundry-platform-backup-v1" -or $manifest.target -ne $Target.ToLowerInvariant()) {
    throw "PostgreSQL backup manifest target or encryption contract is invalid."
}
$image = [string]$manifest.sourceImage
if ([string]::IsNullOrWhiteSpace($image)) {
    throw "PostgreSQL backup manifest does not bind the restore image."
}
$sourceDatabaseSystemIdentifier = [string]$manifest.sourceDatabaseSystemIdentifier
if ($sourceDatabaseSystemIdentifier -notmatch '^\d{10,30}$') {
    throw "PostgreSQL backup manifest has an invalid source database system identifier."
}
$sourceDatabaseBytes = [long]$manifest.sourceDatabaseBytes
if ($sourceDatabaseBytes -le 0) { throw "PostgreSQL backup manifest has an invalid source database size." }

$timestamp = Get-Date -Format "yyyyMMddHHmmss"
$suffix = [Guid]::NewGuid().ToString("N").Substring(0, 8)
$scratchContainer = "foundry-postgres-restore-verify-$suffix"
$scratchVolume = "foundry-postgres-restore-verify-$suffix"
$scratchUser = "foundry_restore"
$scratchDatabase = "foundry_restore"
$scratchPassword = [Guid]::NewGuid().ToString("N")
$containerPath = "/tmp/foundry-platform-restore-$suffix.dump"
$plainHostPath = $null
$restoreSourcePath = $backup.FullName

function Read-Scalar([string]$container, [string]$user, [string]$database, [string]$sql) {
    $value = docker exec $container psql -v ON_ERROR_STOP=1 -U $user -d $database -Atc $sql
    if ($LASTEXITCODE -ne 0) { throw "PostgreSQL reconciliation query failed in $container." }
    return [long]$value.Trim()
}

function Read-ContinuityAnchors([string]$container, [string]$user, [string]$database) {
    $sql = @'
select json_build_object(
    'version', 1,
    'capturedFrom', 'restored-backup-snapshot',
    'anchors', json_build_array(
        json_build_object('id', 'ontology_published_at', 'value', (select max(published_at) from platform_ontology_versions)),
        json_build_object('id', 'object_index_indexed_at', 'value', (select max(indexed_at) from platform_object_index_snapshots)),
        json_build_object('id', 'schema_applied_at', 'value', (select max(applied_at) from platform_schema_baseline where status = 'applied'))
    )
)::text;
'@
    $value = $sql | docker exec -i $container psql -v ON_ERROR_STOP=1 -U $user -d $database -qAt -f -
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace([string]$value)) {
        throw "Reading PostgreSQL business-continuity anchors failed in $container."
    }
    try { return ([string]$value | ConvertFrom-Json) }
    catch { throw "PostgreSQL business-continuity anchor output is invalid in $container." }
}

function Read-AllTableFingerprints([string]$container, [string]$user, [string]$database) {
    $sql = @'
create function pg_temp.table_fingerprint(schema_name text, table_name text)
returns table(row_count text, sum_left text, sum_right text, xor_left text, xor_right text)
language plpgsql as $fingerprint$
begin
    return query execute format(
        $query$select count(*)::text,
            coalesce(sum((('x'||substr(md5(to_jsonb(t)::text),1,16))::bit(64)::bigint)::numeric),0)::text,
            coalesce(sum((('x'||substr(md5(to_jsonb(t)::text),17,16))::bit(64)::bigint)::numeric),0)::text,
            coalesce(bit_xor((('x'||substr(md5(to_jsonb(t)::text),1,16))::bit(64)::bigint)),0)::text,
            coalesce(bit_xor((('x'||substr(md5(to_jsonb(t)::text),17,16))::bit(64)::bigint)),0)::text
        from %I.%I as t$query$,
        schema_name,
        table_name
    );
end
$fingerprint$;

select tables.table_schema || '.' || tables.table_name,
       fingerprint.row_count,
       fingerprint.sum_left,
       fingerprint.sum_right,
       fingerprint.xor_left,
       fingerprint.xor_right
from information_schema.tables as tables
cross join lateral pg_temp.table_fingerprint(tables.table_schema, tables.table_name) as fingerprint
where tables.table_type = 'BASE TABLE'
  and tables.table_schema not in ('pg_catalog', 'information_schema')
order by tables.table_schema, tables.table_name;
'@
    $lines = @($sql | docker exec -i $container psql -v ON_ERROR_STOP=1 -U $user -d $database -qAtF '|' -f -)
    if ($LASTEXITCODE -ne 0 -or $lines.Count -le 0 -or $lines.Count -gt 2000) {
        throw "Reading bounded PostgreSQL table fingerprints failed in $container."
    }
    foreach ($line in $lines) {
        if ([string]$line -notmatch '^[A-Za-z_][A-Za-z0-9_$]*\.[A-Za-z_][A-Za-z0-9_$]*\|\d+\|-?\d+\|-?\d+\|-?\d+\|-?\d+$') {
            throw "PostgreSQL table fingerprint output is invalid in $container."
        }
    }
    return $lines
}

function Read-ManifestSnapshotFingerprints {
    if ($manifest.protectionGrade -ne $true -or $manifest.sourceSnapshot.protocol -ne "pg-export-snapshot-v1" -or $manifest.sourceSnapshot.fingerprintAlgorithm -ne "row-jsonb-md5-sum-xor-v1") {
        throw "Full reconciliation requires a protection-grade exported-snapshot backup manifest."
    }
    $rows = @($manifest.sourceSnapshot.tableFingerprints)
    if ($manifest.sourceSnapshot.applicationTables -ne $rows.Count -or $rows.Count -le 0 -or $rows.Count -gt 2000) {
        throw "Backup manifest exported-snapshot table inventory is invalid."
    }
    $names = @{}
    $lines = foreach ($row in $rows) {
        $name = [string]$row.name
        $fingerprint = [string]$row.fingerprint
        if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_$]*\.[A-Za-z_][A-Za-z0-9_$]*$' -or $fingerprint -notmatch '^\d+\|-?\d+\|-?\d+\|-?\d+\|-?\d+$' -or $names.ContainsKey($name)) {
            throw "Backup manifest exported-snapshot table fingerprint is invalid."
        }
        $names[$name] = $true
        "$name|$fingerprint"
    }
    return @($lines | Sort-Object)
}

$containerStarted = $false
$volumeCreated = $false
$verificationStartedAt = Get-Date
try {
    if ($encryptedBackup) {
        Import-BackupEncryptionKey
        $plainHostPath = Join-Path ([IO.Path]::GetTempPath()) "foundry-platform-restore-$suffix.dump"
        node tools/database/platform_backup_crypto.mjs decrypt --input $backup.FullName --output $plainHostPath | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Decrypting the PostgreSQL backup failed." }
        $restoreSourcePath = $plainHostPath
    } else {
        Write-Warning "Verifying a legacy plaintext PostgreSQL backup. Create a new encrypted backup before relying on this copy."
    }
    docker volume create --label "foundry.platform.purpose=restore-verification" $scratchVolume | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Creating the isolated restore-verification volume failed." }
    $volumeCreated = $true

    docker run --detach --name $scratchContainer `
        --label "foundry.platform.purpose=restore-verification" `
        --network none `
        --mount "type=volume,source=$scratchVolume,target=/var/lib/postgresql" `
        -e "POSTGRES_USER=$scratchUser" `
        -e "POSTGRES_PASSWORD=$scratchPassword" `
        -e "POSTGRES_DB=$scratchDatabase" `
        $image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Starting the isolated restore-verification container failed." }
    $containerStarted = $true

    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt += 1) {
        $previousErrorAction = $ErrorActionPreference
        $ErrorActionPreference = "SilentlyContinue"
        docker exec $scratchContainer pg_isready -U $scratchUser -d $scratchDatabase 2>$null | Out-Null
        $readyExitCode = $LASTEXITCODE
        $ErrorActionPreference = $previousErrorAction
        if ($readyExitCode -eq 0) { $ready = $true; break }
        $running = (docker inspect --format '{{.State.Running}}' $scratchContainer).Trim()
        if ($running -ne "true") { break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) {
        docker logs $scratchContainer
        throw "The isolated restore-verification PostgreSQL instance did not become ready."
    }

    # pg_isready may succeed while the PostGIS entrypoint is still installing
    # extensions. Wait for initialization to finish, then restore into a
    # separate template0 database so image-created extensions cannot collide
    # with the backup's extension ownership.
    $initialized = $false
    for ($attempt = 0; $attempt -lt 60; $attempt += 1) {
        $previousErrorAction = $ErrorActionPreference
        $ErrorActionPreference = "SilentlyContinue"
        $logs = docker logs $scratchContainer 2>&1
        $ErrorActionPreference = $previousErrorAction
        if ($logs -match "PostgreSQL init process complete") { $initialized = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $initialized) { throw "The isolated PostGIS initialization did not complete." }
    $scratchDatabase = "foundry_restore_verify"
    docker exec $scratchContainer psql -v ON_ERROR_STOP=1 -U $scratchUser -d postgres -c "create database $scratchDatabase template template0" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Creating the isolated restore-verification database failed." }

    $ports = (docker inspect --format '{{json .HostConfig.PortBindings}}' $scratchContainer).Trim()
    $networkMode = (docker inspect --format '{{.HostConfig.NetworkMode}}' $scratchContainer).Trim()
    $mounts = (docker inspect --format '{{json .Mounts}}' $scratchContainer).Trim() | ConvertFrom-Json
    $dataMount = @($mounts | Where-Object { $_.Type -eq "volume" -and $_.Name -eq $scratchVolume -and $_.Destination -eq "/var/lib/postgresql" })
    if ($ports -ne "{}" -or $networkMode -ne "none" -or $dataMount.Count -ne 1) {
        throw "Restore target isolation verification failed: ports=$ports network=$networkMode volumeMounts=$($dataMount.Count)"
    }

    docker cp $restoreSourcePath "${scratchContainer}:${containerPath}" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Copying the backup into the isolated container failed." }
    docker exec $scratchContainer pg_restore --list $containerPath | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "PostgreSQL backup catalog verification failed." }
    docker exec $scratchContainer pg_restore -U $scratchUser -d $scratchDatabase --no-owner --no-acl --exit-on-error $containerPath
    if ($LASTEXITCODE -ne 0) { throw "Restoring the backup into the isolated container failed." }

    $tableCount = Read-Scalar $scratchContainer $scratchUser $scratchDatabase "select count(*) from information_schema.tables where table_type='BASE TABLE' and table_schema not in ('pg_catalog','information_schema')"
    if ($tableCount -le 0) { throw "The restored database contains no application tables." }

    if ($FullReconciliation) {
        $sourceFingerprintLines = @(Read-ManifestSnapshotFingerprints)
        $restoredFingerprintLines = @(Read-AllTableFingerprints $scratchContainer $scratchUser $scratchDatabase)
        if ($sourceFingerprintLines.Count -ne $tableCount -or $restoredFingerprintLines.Count -ne $tableCount) {
            throw "Source/restored PostgreSQL table inventory counts are inconsistent."
        }
        $sourceFingerprints = @{}
        foreach ($line in $sourceFingerprintLines) {
            $parts = [string]$line -split '\|', 2
            $sourceFingerprints[$parts[0]] = $parts[1]
        }
        $restoredFingerprints = @{}
        foreach ($line in $restoredFingerprintLines) {
            $parts = [string]$line -split '\|', 2
            $restoredFingerprints[$parts[0]] = $parts[1]
        }
        $sourceNames = @($sourceFingerprints.Keys | Sort-Object)
        $restoredNames = @($restoredFingerprints.Keys | Sort-Object)
        if (($sourceNames -join "`n") -cne ($restoredNames -join "`n")) {
            throw "Source/restored PostgreSQL table inventories differ."
        }
        $reconciliation = foreach ($name in $sourceNames) {
            $sourceFingerprint = [string]$sourceFingerprints[$name]
            $restoredFingerprint = [string]$restoredFingerprints[$name]
            if ($sourceFingerprint -cne $restoredFingerprint) {
                throw "Restore fingerprint reconciliation failed for ${name}."
            }
            $source = [long]($sourceFingerprint -split '\|', 2)[0]
            $restored = [long]($restoredFingerprint -split '\|', 2)[0]
            [ordered]@{
                name = $name
                source = $source
                restored = $restored
                sourceFingerprint = $sourceFingerprint
                restoredFingerprint = $restoredFingerprint
                matched = $true
            }
        }
        $reconciliationScope = "all-base-tables"
        $reconciliationReference = "backup-source-snapshot"
    } else {
        $reconciliation = @([ordered]@{ name = "application_tables_present"; source = $tableCount; restored = $tableCount; matched = $true })
        $reconciliationScope = "restored-structure"
        $reconciliationReference = "restored-backup-snapshot"
    }

    $restoredDatabaseBytes = Read-Scalar $scratchContainer $scratchUser $scratchDatabase "select pg_database_size(current_database())"
    $restoredDatabaseSystemIdentifier = Read-Scalar $scratchContainer $scratchUser $scratchDatabase "select system_identifier from pg_control_system()"
    $durationSeconds = [math]::Round(((Get-Date) - $verificationStartedAt).TotalSeconds, 3)
    $continuityAnchors = if ($Target -eq "Platform") {
        Read-ContinuityAnchors $scratchContainer $scratchUser $scratchDatabase
    } else { $null }
    $result = [ordered]@{
        kind = $targetConfig.evidenceKind
        verifiedAt = (Get-Date).ToUniversalTime().ToString("o")
        backup = $backup.FullName
        sha256 = $hash.Hash
        encrypted = $encryptedBackup
        encryptionFormat = if ($encryptedBackup) { "foundry-platform-backup-v1" } else { $null }
        durationSeconds = $durationSeconds
        sourceDatabaseBytes = $sourceDatabaseBytes
        restoredDatabaseBytes = $restoredDatabaseBytes
        sourceDatabaseSystemIdentifier = [string]$sourceDatabaseSystemIdentifier
        restoredDatabaseSystemIdentifier = [string]$restoredDatabaseSystemIdentifier
        sourceContainer = $sourceContainer
        sourceDatabase = $targetConfig.database
        manifest = $manifestRecord.path
        target = $Target.ToLowerInvariant()
        restoreImage = $image
        isolatedContainer = $scratchContainer
        networkMode = $networkMode
        publishedPorts = 0
        storage = "ephemeral-volume"
        storageVolume = $scratchVolume
        applicationTables = $tableCount
        reconciliationScope = $reconciliationScope
        reconciliationReference = $reconciliationReference
        fingerprintAlgorithm = if ($FullReconciliation) { "row-jsonb-md5-sum-xor-v1" } else { $null }
        reconciliation = @($reconciliation)
        continuityAnchors = $continuityAnchors
    }
    $evidencePath = Join-Path $backup.DirectoryName "restore-verification-$timestamp.json"
    if ($Target -eq "Platform") {
        $candidateEvidencePath = Join-Path $backup.DirectoryName "continuity-candidate-$timestamp-$suffix.json"
        try {
            $result | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath $candidateEvidencePath -Encoding utf8
            $continuityOutput = node tools/database/platform_postgres_backup_continuity.mjs --candidate $candidateEvidencePath
            $continuityExitCode = $LASTEXITCODE
            if ([string]::IsNullOrWhiteSpace([string]$continuityOutput)) { throw "PostgreSQL backup business-continuity assessment returned no result." }
            $result["continuity"] = ([string]$continuityOutput | ConvertFrom-Json)
            if ($continuityExitCode -ne 0 -and $result.continuity.matched -eq $true) { throw "PostgreSQL backup business-continuity assessment exited inconsistently." }
        } finally {
            Remove-Item -LiteralPath $candidateEvidencePath -Force -ErrorAction SilentlyContinue
        }
    }
    $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $evidencePath -Encoding utf8
    if ($Target -eq "Platform" -and $result.continuity.matched -ne $true) {
        Write-Host "evidence=$evidencePath"
        throw "PostgreSQL backup business continuity is $($result.continuity.status); recover the expected state, or explicitly approve audited evidence with platform_postgres_backup_continuity.mjs approve-baseline."
    }
    Write-Host "restore_verified=$($backup.FullName)"
    Write-Host "sha256=$($hash.Hash)"
    Write-Host "application_tables=$tableCount"
    Write-Host "duration_seconds=$durationSeconds"
    Write-Host "source_database_bytes=$sourceDatabaseBytes"
    Write-Host "restored_database_bytes=$restoredDatabaseBytes"
    Write-Host "isolated_container=$scratchContainer"
    Write-Host "network_mode=$networkMode"
    Write-Host "published_ports=0"
    Write-Host "storage=ephemeral-volume"
    foreach ($row in $reconciliation) {
        $reconciledCount = $row.source
        Write-Host "reconciled_$($row.name)=$reconciledCount"
    }
    Write-Host "evidence=$evidencePath"
} catch {
    if ($containerStarted) {
      Write-Warning "Restore verification container logs follow:"
        $previousErrorAction = $ErrorActionPreference
        $ErrorActionPreference = "SilentlyContinue"
        docker logs --tail 200 $scratchContainer 2>&1 | ForEach-Object { Write-Warning $_ }
        $ErrorActionPreference = $previousErrorAction
    }
    throw
} finally {
    if ($plainHostPath) {
        Remove-Item -LiteralPath $plainHostPath -Force -ErrorAction SilentlyContinue
    }
    if ($containerStarted) {
        if (-not $scratchContainer.StartsWith("foundry-postgres-restore-verify-", [StringComparison]::Ordinal)) {
            throw "Refusing to remove unexpected container $scratchContainer"
        }
        $existingContainer = docker ps --all --quiet --filter "name=^${scratchContainer}$"
        if (-not [string]::IsNullOrWhiteSpace($existingContainer)) {
            docker rm --force $scratchContainer | Out-Null
        }
    }
    if ($volumeCreated) {
        if (-not $scratchVolume.StartsWith("foundry-postgres-restore-verify-", [StringComparison]::Ordinal)) {
            throw "Refusing to remove unexpected volume $scratchVolume"
        }
        $existingVolume = docker volume ls --quiet --filter "name=^${scratchVolume}$"
        if (-not [string]::IsNullOrWhiteSpace($existingVolume)) {
            docker volume rm $scratchVolume | Out-Null
        }
    }
}
