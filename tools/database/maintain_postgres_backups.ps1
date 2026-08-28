param(
    [switch]$Apply,
    [string]$PolicyPath = "config/platform-postgres-backup-policy.json",
    [ValidateRange(1, 20)]
    [int]$IntegrityChecksPerRun = 2,
    [ValidateRange(24, 720)]
    [int]$IntegrityMaxAgeHours = 168
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$policyFile = if ([IO.Path]::IsPathRooted($PolicyPath)) { [IO.Path]::GetFullPath($PolicyPath) } else { [IO.Path]::GetFullPath((Join-Path $root $PolicyPath)) }
if (-not $policyFile.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) { throw "Backup policy must stay inside the application root." }
$policy = Get-Content -LiteralPath $policyFile -Raw | ConvertFrom-Json
if ($policy.kind -ne "platform_postgres_backup_policy" -or $policy.version -notin @(1, 2)) { throw "PostgreSQL backup policy kind/version is invalid." }
if ($policy.retainCount -lt 1 -or $policy.retainCount -gt 365) { throw "retainCount must be between 1 and 365." }
if ($policy.maxAgeDays -lt 1 -or $policy.maxAgeDays -gt 3650) { throw "maxAgeDays must be between 1 and 3650." }
if ($policy.version -eq 2) {
    if ($policy.minimumVerifiedCopies -lt 1 -or $policy.minimumVerifiedCopies -gt $policy.retainCount) { throw "minimumVerifiedCopies must be between 1 and retainCount." }
    if ($policy.targetRpoHours -lt 1 -or $policy.targetRpoHours -gt 168) { throw "targetRpoHours must be between 1 and 168." }
    if ($policy.targetRtoMinutes -lt 1 -or $policy.targetRtoMinutes -gt 1440) { throw "targetRtoMinutes must be between 1 and 1440." }
    if ($policy.requireEncryptedBackups -ne $true -and $policy.requireEncryptedBackups -ne $false) { throw "requireEncryptedBackups must be boolean." }
}

$directory = [IO.Path]::GetFullPath((Join-Path $root ([string]$policy.directory)))
if (-not $directory.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) { throw "Backup directory must stay inside the application root." }
New-Item -ItemType Directory -Force -Path $directory | Out-Null

$evidenceFiles = Get-ChildItem -LiteralPath $directory -Filter "restore-verification-*.json" -File
$evidenceByBackup = @{}
foreach ($evidenceFile in $evidenceFiles) {
    try {
        $evidence = Get-Content -LiteralPath $evidenceFile.FullName -Raw | ConvertFrom-Json
        $backupName = [IO.Path]::GetFileName([string]$evidence.backup)
        $allMatched = @($evidence.reconciliation).Count -gt 0 -and @($evidence.reconciliation | Where-Object { $_.matched -ne $true }).Count -eq 0
        $continuityMatched = $evidence.continuity.version -eq 1 -and
            $evidence.continuity.status -eq "verified" -and
            $evidence.continuity.matched -eq $true -and
            @($evidence.continuity.checks | Where-Object { $_.matched -ne $true }).Count -eq 0
        $evidenceHash = [string]$evidence.sha256
        $snapshotBound = $evidence.kind -eq "foundry_postgres_restore_verification" -and
            $evidence.target -eq "platform" -and $evidence.encrypted -eq $true -and
            $evidence.networkMode -eq "none" -and $evidence.publishedPorts -eq 0 -and
            $evidence.storage -eq "ephemeral-volume" -and
            $evidence.reconciliationScope -eq "all-base-tables" -and
            $evidence.reconciliationReference -eq "backup-source-snapshot" -and
            $evidence.fingerprintAlgorithm -eq "row-jsonb-md5-sum-xor-v1"
        if ($backupName -and $snapshotBound -and $allMatched -and $continuityMatched -and $evidenceHash -match '^[A-Fa-f0-9]{64}$') {
            $evidenceByBackup[$backupName] = [ordered]@{ path = $evidenceFile.FullName; sha256 = $evidenceHash.ToUpperInvariant() }
        }
    } catch {
        continue
    }
}

$now = Get-Date
$nowUtc = $now.ToUniversalTime()
$backups = @(Get-ChildItem -LiteralPath $directory -File |
    Where-Object { $_.Name -match '^foundry_platform-.*\.dump(?:\.enc)?$' } |
    Sort-Object LastWriteTimeUtc -Descending)
if ($backups.Count -gt 1000) { throw "PostgreSQL backup inventory exceeds the bounded 1000-file integrity limit." }

$cachedByBackup = @{}
$previousReport = $null
foreach ($reportFile in @(Get-ChildItem -LiteralPath $directory -Filter "retention-*.json" -File | Sort-Object LastWriteTimeUtc -Descending)) {
    try {
        if ($reportFile.Length -le 0 -or $reportFile.Length -gt 1048576) { continue }
        $candidateReport = Get-Content -LiteralPath $reportFile.FullName -Raw | ConvertFrom-Json
        # A critical report can still contain valid per-backup scrub records while
        # other backups remain unchecked. Reuse those records so the bounded scrub
        # converges across scheduler runs instead of restarting from the last fully
        # green report. Every cached record is rebound below to current restore
        # evidence, file length, hash, and maximum age before it is trusted.
        if ($candidateReport.kind -eq "platform_postgres_backup_retention" -and
            $candidateReport.status -in @("ok", "critical") -and
            $null -ne $candidateReport.integrityRecords) {
            $previousReport = $candidateReport
            break
        }
    } catch {
        continue
    }
}
foreach ($record in @($previousReport.integrityRecords)) {
    $checkedAt = [datetime]::MinValue
    if ($record.filename -match '^foundry_platform-.*\.dump(?:\.enc)?$' -and
        [string]$record.sha256 -match '^[A-Fa-f0-9]{64}$' -and
        [long]$record.bytes -ge 0 -and
        [datetime]::TryParse([string]$record.checkedAt, [ref]$checkedAt)) {
        $cachedByBackup[[string]$record.filename] = [ordered]@{
            filename = [string]$record.filename
            sha256 = ([string]$record.sha256).ToUpperInvariant()
            bytes = [long]$record.bytes
            checkedAt = $checkedAt.ToUniversalTime()
        }
    }
}

$items = @()
for ($index = 0; $index -lt $backups.Count; $index += 1) {
    $backup = $backups[$index]
    $ageDays = ($nowUtc - $backup.LastWriteTimeUtc).TotalDays
    $evidenceRecord = if ($evidenceByBackup.ContainsKey($backup.Name)) { $evidenceByBackup[$backup.Name] } else { $null }
    $cached = if ($cachedByBackup.ContainsKey($backup.Name)) { $cachedByBackup[$backup.Name] } else { $null }
    $cacheAgeHours = if ($cached) { ($nowUtc - $cached.checkedAt).TotalHours } else { [double]::PositiveInfinity }
    $cacheValid = $null -ne $evidenceRecord -and $null -ne $cached -and
        $cached.sha256 -eq [string]$evidenceRecord.sha256 -and
        $cached.bytes -eq [long]$backup.Length -and
        $cacheAgeHours -ge 0 -and $cacheAgeHours -le $IntegrityMaxAgeHours
    $items += [pscustomobject]@{
        index = $index
        backup = $backup
        ageDays = $ageDays
        evidence = $evidenceRecord
        cached = $cached
        cacheValid = $cacheValid
        cacheCheckedAt = if ($cacheValid) { $cached.checkedAt } else { [datetime]::MinValue }
        potentialDeletion = $index -ge [int]$policy.retainCount -and $ageDays -ge [int]$policy.maxAgeDays
    }
}

$selectedForHash = @{}
if ($cachedByBackup.Count -eq 0) {
    foreach ($item in @($items | Where-Object { $null -ne $_.evidence })) { $selectedForHash[$item.backup.Name] = $true }
} else {
    $scrubOrder = @($items | Where-Object { $null -ne $_.evidence } | Sort-Object `
        @{ Expression = { if ($_.cacheValid) { 1 } else { 0 } } },
        @{ Expression = { $_.cacheCheckedAt } },
        @{ Expression = { $_.backup.Name } })
    foreach ($item in @($scrubOrder | Select-Object -First $IntegrityChecksPerRun)) { $selectedForHash[$item.backup.Name] = $true }
}
foreach ($item in @($items | Where-Object { $_.potentialDeletion -and $null -ne $_.evidence })) {
    $selectedForHash[$item.backup.Name] = $true
}

$candidates = @()
$integrityEvidenceBackedCount = @($items | Where-Object { $null -ne $_.evidence }).Count
$integrityCheckedCount = 0
$integrityMatchedCount = 0
$integrityMismatchCount = 0
$integrityUncheckedCount = 0
$integrityCheckedBytes = 0L
$integrityHashedCount = 0
$integrityHashedBytes = 0L
$integrityCachedCount = 0
$integrityStaleCount = 0
$integrityFailures = @()
$integrityRecords = @()
$freshVerifiedByName = @{}
foreach ($item in $items) {
    $backup = $item.backup
    $evidenceRecord = $item.evidence
    $verified = $false
    if ($evidenceRecord -and $selectedForHash.ContainsKey($backup.Name)) {
        $actualHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $backup.FullName).Hash.ToUpperInvariant()
        $verified = $actualHash -eq [string]$evidenceRecord.sha256
        $integrityHashedCount += 1
        $integrityHashedBytes += [long]$backup.Length
        $integrityCheckedCount += 1
        $integrityCheckedBytes += [long]$backup.Length
        if ($verified) {
            $integrityMatchedCount += 1
            $freshVerifiedByName[$backup.Name] = $true
            $integrityRecords += [ordered]@{ filename = $backup.Name; sha256 = $actualHash; bytes = [long]$backup.Length; checkedAt = $nowUtc.ToString("o") }
        } else {
            $integrityMismatchCount += 1
            $integrityFailures += [ordered]@{
                filename = $backup.Name
                bytes = [long]$backup.Length
                evidencePath = [string]$evidenceRecord.path
            }
        }
    } elseif ($evidenceRecord -and $item.cacheValid) {
        $verified = $true
        $integrityCachedCount += 1
        $integrityCheckedCount += 1
        $integrityMatchedCount += 1
        $integrityCheckedBytes += [long]$backup.Length
        $integrityRecords += [ordered]@{ filename = $backup.Name; sha256 = $item.cached.sha256; bytes = [long]$backup.Length; checkedAt = $item.cached.checkedAt.ToString("o") }
    } elseif ($evidenceRecord) {
        $integrityUncheckedCount += 1
        $integrityStaleCount += 1
    }
    $eligible = $item.potentialDeletion
    if ($policy.requireVerificationBeforeDelete -eq $true) { $eligible = $eligible -and $freshVerifiedByName.ContainsKey($backup.Name) }
    if ($eligible) {
        $candidates += [ordered]@{
            filename = $backup.Name
            path = $backup.FullName
            bytes = $backup.Length
            ageDays = [math]::Round($item.ageDays, 2)
            verified = $verified
            evidencePath = if ($verified) { $evidenceRecord.path } else { $null }
        }
    }
}

$deletedBytes = 0L
$deletedCount = 0
$deletedNames = @{}
if ($Apply -and $integrityMismatchCount -eq 0 -and $integrityUncheckedCount -eq 0) {
    foreach ($candidate in $candidates) {
        $resolved = [IO.Path]::GetFullPath([string]$candidate.path)
        $leaf = [IO.Path]::GetFileName($resolved)
        if (-not $resolved.StartsWith("$directory\", [StringComparison]::OrdinalIgnoreCase) -or $leaf -notmatch '^foundry_platform-.*\.dump(?:\.enc)?$') {
            throw "Refusing to remove unexpected backup path $resolved"
        }
        Remove-Item -LiteralPath $resolved -Force
        $deletedBytes += [long]$candidate.bytes
        $deletedCount += 1
        $deletedNames[$leaf] = $true
        if ($candidate.evidencePath) {
            $evidencePath = [IO.Path]::GetFullPath([string]$candidate.evidencePath)
            if ($evidencePath.StartsWith("$directory\", [StringComparison]::OrdinalIgnoreCase)) {
                Remove-Item -LiteralPath $evidencePath -Force
            }
        }
    }
}
$integrityRecords = @($integrityRecords | Where-Object { -not $deletedNames.ContainsKey([string]$_.filename) })

$timestamp = Get-Date -Format "yyyyMMddHHmmssfff"
$result = [ordered]@{
    kind = "platform_postgres_backup_retention"
    generatedAt = (Get-Date).ToUniversalTime().ToString("o")
    status = if ($integrityMismatchCount -eq 0 -and $integrityUncheckedCount -eq 0) { "ok" } else { "critical" }
    applied = [bool]$Apply
    policy = [ordered]@{
        retainCount = [int]$policy.retainCount
        maxAgeDays = [int]$policy.maxAgeDays
        requireVerificationBeforeDelete = [bool]$policy.requireVerificationBeforeDelete
        integrityChecksPerRun = $IntegrityChecksPerRun
        integrityMaxAgeHours = $IntegrityMaxAgeHours
    }
    inventoryCount = $backups.Count
    integrityEvidenceBackedCount = $integrityEvidenceBackedCount
    integrityCheckedCount = $integrityCheckedCount
    integrityMatchedCount = $integrityMatchedCount
    integrityMismatchCount = $integrityMismatchCount
    integrityUncheckedCount = $integrityUncheckedCount
    integrityCheckedBytes = $integrityCheckedBytes
    integrityHashedCount = $integrityHashedCount
    integrityHashedBytes = $integrityHashedBytes
    integrityCachedCount = $integrityCachedCount
    integrityStaleCount = $integrityStaleCount
    integrityFailures = $integrityFailures
    integrityRecords = $integrityRecords
    eligibleCount = $candidates.Count
    deletedCount = $deletedCount
    deletedBytes = $deletedBytes
    candidates = $candidates
}
$reportPath = Join-Path $directory "retention-$timestamp.json"
$result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $reportPath -Encoding utf8
Write-Host "retention_mode=$(if ($Apply) { 'apply' } else { 'preview' })"
Write-Host "inventory_count=$($backups.Count)"
Write-Host "integrity_evidence_backed_count=$integrityEvidenceBackedCount"
Write-Host "eligible_count=$($candidates.Count)"
Write-Host "deleted_count=$deletedCount"
Write-Host "integrity_checked_count=$integrityCheckedCount"
Write-Host "integrity_matched_count=$integrityMatchedCount"
Write-Host "integrity_mismatch_count=$integrityMismatchCount"
Write-Host "integrity_unchecked_count=$integrityUncheckedCount"
Write-Host "integrity_hashed_count=$integrityHashedCount"
Write-Host "integrity_hashed_bytes=$integrityHashedBytes"
Write-Host "integrity_cached_count=$integrityCachedCount"
Write-Host "report=$reportPath"
if ($integrityMismatchCount -gt 0) {
    throw "PostgreSQL backup integrity verification failed for $integrityMismatchCount evidence-backed backup(s); no retention deletion was performed."
}
if ($integrityUncheckedCount -gt 0) {
    throw "PostgreSQL backup integrity coverage is incomplete for $integrityUncheckedCount backup(s); no retention deletion was performed."
}
