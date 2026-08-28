param(
    [ValidateSet("Platform", "Map")]
    [string]$Target = "Platform",
    [string]$OutputDirectory = "",
    [ValidatePattern('^[a-z][a-z0-9_]{0,62}$')]
    [string]$SourceDatabase = "",
    [Alias("RequireQuiescedSource")]
    [switch]$ProtectionGrade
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
        throw "PLATFORM_BACKUP_ENCRYPTION_KEY must contain at least 32 bytes. Run npm run docker:init or configure it in the backup environment."
    }
}

Import-BackupEncryptionKey

$targetConfig = if ($Target -eq "Map") {
    [ordered]@{
        container = "foundry-platform-map-postgis"
        database = "foundry_gotham_gis"
        user = "foundry_gotham_gis"
        filenamePrefix = "foundry_map_postgres"
        outputDirectory = "backups/map-postgres"
        manifestKind = "platform_map_postgres_backup_manifest"
    }
} else {
    [ordered]@{
        container = "foundry-platform-postgres"
        database = "foundry_platform"
        user = "foundry_platform"
        filenamePrefix = "foundry_platform"
        outputDirectory = "backups/postgres"
        manifestKind = "platform_postgres_backup_manifest"
    }
}
if (-not [string]::IsNullOrWhiteSpace($SourceDatabase)) {
    $targetConfig.database = $SourceDatabase
}
$container = [string]$targetConfig.container
$state = docker inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' $container 2>$null
if ($LASTEXITCODE -ne 0 -or $state.Trim() -ne "running|healthy") {
    throw "$container must be running and healthy before backup."
}
$sourceDatabaseSystemIdentifier = (docker exec $container psql -v ON_ERROR_STOP=1 -U $targetConfig.user -d $targetConfig.database -Atc "select system_identifier from pg_control_system()").Trim()
if ($LASTEXITCODE -ne 0 -or $sourceDatabaseSystemIdentifier -notmatch '^\d{10,30}$') {
    throw "Reading the source PostgreSQL system identifier failed."
}
$sourceImage = (docker inspect --format '{{.Config.Image}}' $container).Trim()
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($sourceImage)) {
    throw "Reading the source PostgreSQL image failed."
}
$sourceDatabaseBytes = [long](docker exec $container psql -v ON_ERROR_STOP=1 -U $targetConfig.user -d $targetConfig.database -Atc "select pg_database_size(current_database())").Trim()
if ($LASTEXITCODE -ne 0 -or $sourceDatabaseBytes -le 0) {
    throw "Reading the source PostgreSQL database size failed."
}

function Start-ExportedSnapshot {
    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = "docker.exe"
    $startInfo.Arguments = "exec -i $container psql -X -q -A -t -v ON_ERROR_STOP=1 -U $($targetConfig.user) -d $($targetConfig.database)"
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardInput = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    if (-not $process.Start()) { throw "Starting the PostgreSQL exported-snapshot holder failed." }
    try {
        $process.StandardInput.WriteLine("begin isolation level repeatable read read only;")
        $process.StandardInput.WriteLine("select 'snapshot=' || pg_export_snapshot();")
        $process.StandardInput.Flush()
        $snapshotId = $null
        while (-not $process.HasExited) {
            $line = $process.StandardOutput.ReadLine()
            if ($null -eq $line) { break }
            if ($line.StartsWith("snapshot=")) {
                $snapshotId = $line.Substring("snapshot=".Length).Trim()
                break
            }
        }
        if ($snapshotId -notmatch '^[0-9A-Fa-f-]{8,128}$') {
            $errorText = $process.StandardError.ReadToEnd()
            throw "Exporting the PostgreSQL backup snapshot failed. $errorText"
        }
        return [ordered]@{ process = $process; snapshotId = $snapshotId }
    } catch {
        if (-not $process.HasExited) { $process.Kill() }
        $process.Dispose()
        throw
    }
}

function Close-ExportedSnapshot($holder, [bool]$Commit) {
    if ($null -eq $holder -or $null -eq $holder.process) { return }
    $process = $holder.process
    if (-not $process.HasExited) {
        try {
            $process.StandardInput.WriteLine($(if ($Commit) { "commit;" } else { "rollback;" }))
            $process.StandardInput.WriteLine("\q")
            $process.StandardInput.Close()
            if (-not $process.WaitForExit(30000)) { $process.Kill() }
        } catch {
            if (-not $process.HasExited) { $process.Kill() }
            if ($Commit) { throw }
        }
    }
    if ($Commit -and $process.ExitCode -ne 0) {
        $errorText = $process.StandardError.ReadToEnd()
        $process.Dispose()
        throw "Closing the PostgreSQL exported snapshot failed. $errorText"
    }
    $process.Dispose()
}

function Read-SnapshotTableFingerprints([string]$SnapshotId) {
    if ($SnapshotId -notmatch '^[0-9A-Fa-f-]{8,128}$') { throw "Unsafe PostgreSQL exported snapshot identifier." }
    $sql = @"
begin isolation level repeatable read read only;
set transaction snapshot '$SnapshotId';
select format(
  'select %L || ''|'' || count(*)::text || ''|'' || ' ||
  'coalesce(sum(((''x''||substr(md5(to_jsonb(t)::text),1,16))::bit(64)::bigint)::numeric),0)::text || ''|'' || ' ||
  'coalesce(sum(((''x''||substr(md5(to_jsonb(t)::text),17,16))::bit(64)::bigint)::numeric),0)::text || ''|'' || ' ||
  'coalesce(bit_xor(((''x''||substr(md5(to_jsonb(t)::text),1,16))::bit(64)::bigint)),0)::text || ''|'' || ' ||
  'coalesce(bit_xor(((''x''||substr(md5(to_jsonb(t)::text),17,16))::bit(64)::bigint)),0)::text from %I.%I as t',
  tables.table_schema || '.' || tables.table_name,
  tables.table_schema,
  tables.table_name
)
from information_schema.tables as tables
where tables.table_type = 'BASE TABLE'
  and tables.table_schema not in ('pg_catalog', 'information_schema')
order by tables.table_schema, tables.table_name
\gexec
commit;
"@
    $lines = @($sql | docker exec -i $container psql -X -v ON_ERROR_STOP=1 -U $targetConfig.user -d $targetConfig.database -qAtF '|' -f -)
    if ($LASTEXITCODE -ne 0 -or $lines.Count -le 0 -or $lines.Count -gt 2000) {
        throw "Reading exported-snapshot PostgreSQL table fingerprints failed."
    }
    $rows = foreach ($line in $lines) {
        if ([string]$line -notmatch '^([A-Za-z_][A-Za-z0-9_$]*\.[A-Za-z_][A-Za-z0-9_$]*)\|(\d+\|-?\d+\|-?\d+\|-?\d+\|-?\d+)$') {
            throw "Exported-snapshot PostgreSQL table fingerprint output is invalid."
        }
        [ordered]@{ name = $Matches[1]; fingerprint = $Matches[2] }
    }
    return @($rows)
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$plainFilename = "$($targetConfig.filenamePrefix)-$timestamp.dump"
$filename = "$plainFilename.enc"
$containerPath = "/tmp/$plainFilename"
$resolvedOutput = Join-Path $root $(if ([string]::IsNullOrWhiteSpace($OutputDirectory)) { $targetConfig.outputDirectory } else { $OutputDirectory })
New-Item -ItemType Directory -Force -Path $resolvedOutput | Out-Null
$hostPath = Join-Path $resolvedOutput $filename
$plainHostPath = Join-Path ([IO.Path]::GetTempPath()) "foundry-platform-backup-$([Guid]::NewGuid().ToString('N')).dump"
$snapshotHolder = $null
$sourceSnapshot = $null

try {
    if ($ProtectionGrade) {
        $snapshotHolder = Start-ExportedSnapshot
    }

    try {
        $snapshotArgument = if ($ProtectionGrade) { "--snapshot=$($snapshotHolder.snapshotId)" } else { $null }
        docker exec $container pg_dump -U $targetConfig.user -d $targetConfig.database --format=custom --compress=6 --no-owner --no-acl $snapshotArgument --file=$containerPath
        if ($LASTEXITCODE -ne 0) {
            throw "PostgreSQL backup failed."
        }
        if ($ProtectionGrade) {
            $fingerprints = @(Read-SnapshotTableFingerprints $snapshotHolder.snapshotId)
            $sourceSnapshot = [ordered]@{
                protocol = "pg-export-snapshot-v1"
                capturedAt = (Get-Date).ToUniversalTime().ToString("o")
                fingerprintAlgorithm = "row-jsonb-md5-sum-xor-v1"
                applicationTables = $fingerprints.Count
                tableFingerprints = $fingerprints
            }
            Close-ExportedSnapshot $snapshotHolder $true
            $snapshotHolder = $null
        }
        docker exec $container pg_restore --list $containerPath | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "PostgreSQL backup catalog verification failed."
        }
        docker cp "${container}:${containerPath}" $plainHostPath | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Copying the PostgreSQL backup to the host failed."
        }
        node tools/database/platform_backup_crypto.mjs encrypt --input $plainHostPath --output $hostPath | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Encrypting the PostgreSQL backup failed."
        }
    } finally {
        docker exec $container rm -f $containerPath 2>$null | Out-Null
        Remove-Item -LiteralPath $plainHostPath -Force -ErrorAction SilentlyContinue
    }

} finally {
    if ($snapshotHolder) { Close-ExportedSnapshot $snapshotHolder $false }
}

$file = Get-Item -LiteralPath $hostPath
$hash = Get-FileHash -Algorithm SHA256 -LiteralPath $hostPath
$manifestPath = Join-Path $resolvedOutput "backup-manifest-$timestamp.json"
$relativePath = $file.FullName.Replace("$($root.Path)\", "").Replace("\", "/")
[ordered]@{
    kind = $targetConfig.manifestKind
    createdAt = $file.LastWriteTimeUtc.ToString("o")
    filename = $file.Name
    relativePath = $relativePath
    bytes = $file.Length
    sha256 = $hash.Hash
    encrypted = $true
    encryptionFormat = "foundry-platform-backup-v1"
    cipher = "aes-256-gcm"
    kdf = "scrypt"
    sourceContainer = $container
    sourceImage = $sourceImage
    sourceDatabase = $targetConfig.database
    sourceDatabaseBytes = $sourceDatabaseBytes
    sourceDatabaseSystemIdentifier = $sourceDatabaseSystemIdentifier
    protectionGrade = [bool]$ProtectionGrade
    sourceSnapshot = $sourceSnapshot
    target = $Target.ToLowerInvariant()
} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding utf8
Write-Host "backup=$($file.FullName)"
Write-Host "bytes=$($file.Length)"
Write-Host "sha256=$($hash.Hash)"
Write-Host "manifest=$manifestPath"
Write-Host "protection_grade=$([bool]$ProtectionGrade)"
