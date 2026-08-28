const GIB = 1024 * 1024 * 1024;

export const defaultWalStorageThresholds = {
  warningSlotRetainedBytes: 1 * GIB,
  criticalSlotRetainedBytes: 10 * GIB,
  warningWalDirectoryBytes: 4 * GIB,
  criticalWalDirectoryBytes: 16 * GIB,
  warningWalDirectoryMaxWalMultiplier: 4,
  criticalWalDirectoryMaxWalMultiplier: 16
};

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function parsePostgresSize(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*(B|kB|MB|GB|TB)?$/i);
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  const unit = (match[2] ?? "B").toUpperCase();
  const multiplier = unit === "KB" ? 1024
    : unit === "MB" ? 1024 ** 2
      : unit === "GB" ? 1024 ** 3
        : unit === "TB" ? 1024 ** 4
          : 1;
  return Math.round(amount * multiplier);
}

function statusFromReasons(reasons) {
  return reasons.some((reason) => reason.startsWith("critical_"))
    ? "critical"
    : reasons.length
      ? "attention"
      : "ok";
}

export function normalizeReplicationSlot(row, thresholds = defaultWalStorageThresholds) {
  const retainedBytes = numberValue(row.retained_bytes);
  const safeWalSize = parsePostgresSize(row.safe_wal_size);
  const walStatus = typeof row.wal_status === "string" ? row.wal_status : undefined;
  const invalidationReason = typeof row.invalidation_reason === "string" ? row.invalidation_reason : undefined;
  const reasons = [];
  if (walStatus === "lost" || invalidationReason) reasons.push("critical_replication_slot_invalidated");
  else if (walStatus === "unreserved") reasons.push("replication_slot_wal_unreserved");
  if (retainedBytes >= thresholds.criticalSlotRetainedBytes) reasons.push("critical_replication_slot_wal_retention");
  else if (retainedBytes >= thresholds.warningSlotRetainedBytes) reasons.push("replication_slot_wal_retention");
  if (safeWalSize !== undefined && safeWalSize <= 0) reasons.push("critical_replication_slot_safe_wal_exhausted");
  return {
    slot: row.slot_name,
    slotType: row.slot_type,
    database: row.database ?? undefined,
    active: Boolean(row.active),
    restartLsn: row.restart_lsn ?? undefined,
    confirmedFlushLsn: row.confirmed_flush_lsn ?? undefined,
    retainedBytes,
    walStatus,
    safeWalSize,
    inactiveSince: nullableIso(row.inactive_since),
    invalidationReason,
    status: statusFromReasons(reasons),
    reasons
  };
}

export function summarizeReplicationSlots(slots) {
  const attention = slots.filter((slot) => slot.status === "attention");
  const critical = slots.filter((slot) => slot.status === "critical");
  return {
    status: critical.length ? "critical" : attention.length ? "attention" : "ok",
    slots: slots.length,
    activeSlots: slots.filter((slot) => slot.active).length,
    inactiveSlots: slots.filter((slot) => !slot.active).length,
    attentionSlots: attention.length,
    criticalSlots: critical.length,
    retainedBytes: slots.reduce((sum, slot) => sum + slot.retainedBytes, 0),
    maxRetainedBytes: slots.reduce((max, slot) => Math.max(max, slot.retainedBytes), 0)
  };
}

export function normalizeWalDirectory(row, settings = {}, thresholds = defaultWalStorageThresholds) {
  if (!row || row.unavailable) {
    return { status: "unavailable", available: false, error: row?.error };
  }
  const bytes = numberValue(row.bytes);
  const maxWalBytes = parsePostgresSize(settings.max_wal_size);
  const warningBytes = Math.max(
    thresholds.warningWalDirectoryBytes,
    (maxWalBytes ?? 0) * thresholds.warningWalDirectoryMaxWalMultiplier
  );
  const criticalBytes = Math.max(
    thresholds.criticalWalDirectoryBytes,
    (maxWalBytes ?? 0) * thresholds.criticalWalDirectoryMaxWalMultiplier
  );
  const reasons = [];
  if (bytes >= criticalBytes) reasons.push("critical_wal_directory_bytes");
  else if (bytes >= warningBytes) reasons.push("large_wal_directory_bytes");
  return {
    status: statusFromReasons(reasons),
    available: true,
    reasons,
    files: numberValue(row.files),
    bytes,
    latestModified: nullableIso(row.latest_modified),
    maxWalBytes,
    warningBytes,
    criticalBytes
  };
}

export function normalizeArchiver(row, archiveMode) {
  const enabled = archiveMode === "on" || archiveMode === "always";
  const lastArchivedAt = nullableIso(row?.last_archived_time);
  const lastFailedAt = nullableIso(row?.last_failed_time);
  const unresolvedFailure = enabled && Boolean(lastFailedAt) && (!lastArchivedAt || lastFailedAt > lastArchivedAt);
  return {
    status: unresolvedFailure ? "critical" : "ok",
    enabled,
    archiveMode,
    archivedCount: numberValue(row?.archived_count),
    failedCount: numberValue(row?.failed_count),
    lastArchivedAt,
    lastFailedAt,
    statsReset: nullableIso(row?.stats_reset),
    unresolvedFailure,
    reasons: unresolvedFailure ? ["critical_wal_archiver_failure"] : []
  };
}

function normalizedSetting(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : undefined;
}

function configuredArchiveTarget(command, library) {
  const normalizedCommand = normalizedSetting(command);
  const normalizedLibrary = normalizedSetting(library);
  const commandConfigured = Boolean(normalizedCommand && normalizedCommand !== "(disabled)");
  const libraryConfigured = Boolean(normalizedLibrary && normalizedLibrary !== "(disabled)");
  return commandConfigured || libraryConfigured;
}

export function normalizePostgresDurability(settings = {}) {
  const fsync = normalizedSetting(settings.fsync);
  const fullPageWrites = normalizedSetting(settings.fullPageWrites ?? settings.full_page_writes);
  const synchronousCommit = normalizedSetting(settings.synchronousCommit ?? settings.synchronous_commit);
  const dataChecksums = normalizedSetting(settings.dataChecksums ?? settings.data_checksums);
  const walLevel = normalizedSetting(settings.walLevel ?? settings.wal_level);
  const walCompression = normalizedSetting(settings.walCompression ?? settings.wal_compression);
  const archiveMode = normalizedSetting(settings.archiveMode ?? settings.archive_mode);
  const archiveCommand = settings.archiveCommand ?? settings.archive_command;
  const archiveLibrary = settings.archiveLibrary ?? settings.archive_library;
  const archiveEnabled = archiveMode === "on" || archiveMode === "always";
  const archiveTargetConfigured = configuredArchiveTarget(archiveCommand, archiveLibrary);
  const reasons = [];
  if (fsync !== "on") reasons.push("critical_fsync_disabled");
  if (fullPageWrites !== "on") reasons.push("critical_full_page_writes_disabled");
  if (synchronousCommit === "off") reasons.push("critical_synchronous_commit_disabled");
  else if (!synchronousCommit) reasons.push("synchronous_commit_unknown");
  if (dataChecksums !== "on") reasons.push("data_checksums_disabled");
  if (walLevel === "minimal") reasons.push("wal_level_minimal");
  else if (!walLevel) reasons.push("wal_level_unknown");
  if (archiveEnabled && !archiveTargetConfigured) reasons.push("critical_wal_archive_target_missing");
  const pitrCapable = archiveEnabled && archiveTargetConfigured && walLevel !== "minimal";
  return {
    status: statusFromReasons(reasons),
    reasons,
    fsync,
    fullPageWrites,
    synchronousCommit,
    dataChecksums,
    walLevel,
    walCompression,
    archiveEnabled,
    archiveTargetConfigured,
    pitrCapable
  };
}

export function normalizeWalEfficiency(settings = {}) {
  const fullPageWrites = normalizedSetting(settings.fullPageWrites ?? settings.full_page_writes);
  const walCompression = normalizedSetting(settings.walCompression ?? settings.wal_compression);
  const reasons = [];
  if (!walCompression) reasons.push("wal_compression_unknown");
  else if (fullPageWrites === "on" && walCompression === "off") reasons.push("wal_compression_disabled");
  return {
    status: statusFromReasons(reasons),
    reasons,
    walCompression
  };
}

function walStorageStatus(slotSummary, walDirectory, archiver, durability, efficiency, configurationStatus, requireWalDirectory) {
  if (slotSummary.status === "critical" || archiver.status === "critical" || walDirectory.status === "critical" || durability.status === "critical") return "critical";
  if (slotSummary.status === "attention" || walDirectory.status === "attention" || durability.status === "attention" || efficiency.status === "attention" || configurationStatus === "attention") return "attention";
  if (requireWalDirectory && !walDirectory.available) return "attention";
  return "ok";
}

async function safeQuery(client, sql, params = []) {
  try {
    return { rows: (await client.query(sql, params)).rows };
  } catch (error) {
    return { rows: [], unavailable: true, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function readPostgresWalStorage(client, options = {}) {
  const thresholds = options.thresholds ?? defaultWalStorageThresholds;
  const settingsResult = await safeQuery(client, `select current_setting('server_version_num')::integer as server_version_num,
                              current_setting('server_version') as server_version,
                              current_setting('archive_mode', true) as archive_mode,
                              current_setting('archive_command', true) as archive_command,
                              current_setting('archive_library', true) as archive_library,
                              current_setting('fsync', true) as fsync,
                              current_setting('full_page_writes', true) as full_page_writes,
                              current_setting('synchronous_commit', true) as synchronous_commit,
                              current_setting('data_checksums', true) as data_checksums,
                              current_setting('wal_level', true) as wal_level,
                              current_setting('wal_compression', true) as wal_compression,
                              current_setting('max_wal_size', true) as max_wal_size,
                              current_setting('wal_keep_size', true) as wal_keep_size,
                              current_setting('max_slot_wal_keep_size', true) as max_slot_wal_keep_size`);
  const slotsResult = await safeQuery(client, `select slot_name, slot_type, database, active, restart_lsn::text, confirmed_flush_lsn::text,
                              case when restart_lsn is null then 0 else pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)::bigint end as retained_bytes,
                              to_jsonb(slot)->>'wal_status' as wal_status,
                              to_jsonb(slot)->>'safe_wal_size' as safe_wal_size,
                              to_jsonb(slot)->>'inactive_since' as inactive_since,
                              to_jsonb(slot)->>'invalidation_reason' as invalidation_reason
                       from pg_replication_slots slot
                       order by retained_bytes desc, slot_name asc
                       limit $1`, [Math.max(1, Math.min(Number(options.slotLimit ?? 100), 100))]);
  const archiverResult = await safeQuery(client, `select archived_count, failed_count, last_archived_time, last_failed_time, stats_reset from pg_stat_archiver`);
  const walDirectoryResult = await safeQuery(client, `select count(*)::integer as files, coalesce(sum(size), 0)::bigint as bytes,
                              max(modification) as latest_modified from pg_ls_waldir()`);
  const tablespacesResult = await safeQuery(client, `select spcname as tablespace, pg_tablespace_size(oid)::bigint as bytes
                       from pg_tablespace order by bytes desc, spcname asc limit $1`, [Math.max(1, Math.min(Number(options.tablespaceLimit ?? 100), 100))]);
  const settingsRow = settingsResult.rows[0] ?? {};
  const settings = {
    available: !settingsResult.unavailable,
    serverVersionNum: numberValue(settingsRow.server_version_num),
    serverVersion: settingsRow.server_version,
    archiveMode: settingsRow.archive_mode,
    archiveCommand: settingsRow.archive_command,
    archiveLibrary: settingsRow.archive_library,
    fsync: settingsRow.fsync,
    fullPageWrites: settingsRow.full_page_writes,
    synchronousCommit: settingsRow.synchronous_commit,
    dataChecksums: settingsRow.data_checksums,
    walLevel: settingsRow.wal_level,
    walCompression: settingsRow.wal_compression,
    maxWalSize: settingsRow.max_wal_size,
    walKeepSize: settingsRow.wal_keep_size,
    maxSlotWalKeepSize: settingsRow.max_slot_wal_keep_size,
    error: settingsResult.error
  };
  const slots = slotsResult.rows.map((row) => normalizeReplicationSlot(row, thresholds));
  const slotSummary = summarizeReplicationSlots(slots);
  const walDirectory = normalizeWalDirectory(
    walDirectoryResult.unavailable ? { unavailable: true, error: walDirectoryResult.error } : walDirectoryResult.rows[0],
    { max_wal_size: settings.maxWalSize },
    thresholds
  );
  const archiver = normalizeArchiver(archiverResult.rows[0], settings.archiveMode);
  const durability = normalizePostgresDurability(settings);
  const efficiency = normalizeWalEfficiency(settings);
  const tablespaces = tablespacesResult.rows.map((row) => ({ tablespace: row.tablespace, bytes: numberValue(row.bytes) }));
  const configurationReasons = [];
  if (settingsResult.unavailable) configurationReasons.push("wal_settings_unavailable");
  if (slotsResult.unavailable) configurationReasons.push("replication_slots_unavailable");
  if (archiverResult.unavailable && (settings.archiveMode === "on" || settings.archiveMode === "always")) {
    configurationReasons.push("wal_archiver_status_unavailable");
  }
  const maxSlotWalRetentionUnlimited = slotSummary.slots > 0 && settings.maxSlotWalKeepSize === "-1";
  if (maxSlotWalRetentionUnlimited) configurationReasons.push("replication_slot_wal_retention_unbounded");
  const configurationStatus = configurationReasons.length ? "attention" : "ok";
  const status = walStorageStatus(
    slotSummary,
    walDirectory,
    archiver,
    durability,
    efficiency,
    configurationStatus,
    Boolean(options.requireWalDirectory)
  );
  return {
    status,
    summary: {
      status,
      serverVersion: settings.serverVersion,
      archiveMode: settings.archiveMode,
      durabilityStatus: durability.status,
      durabilityReasons: durability.reasons,
      fsync: durability.fsync,
      fullPageWrites: durability.fullPageWrites,
      synchronousCommit: durability.synchronousCommit,
      dataChecksums: durability.dataChecksums,
      walLevel: durability.walLevel,
      walCompression: durability.walCompression,
      walEfficiencyStatus: efficiency.status,
      walEfficiencyReasons: efficiency.reasons,
      pitrCapable: durability.pitrCapable,
      configurationStatus,
      configurationReasons,
      maxSlotWalRetentionUnlimited,
      replicationSlots: slotSummary.slots,
      activeReplicationSlots: slotSummary.activeSlots,
      inactiveReplicationSlots: slotSummary.inactiveSlots,
      attentionReplicationSlots: slotSummary.attentionSlots,
      criticalReplicationSlots: slotSummary.criticalSlots,
      replicationSlotRetainedBytes: slotSummary.retainedBytes,
      maxReplicationSlotRetainedBytes: slotSummary.maxRetainedBytes,
      walDirectoryStatus: walDirectory.status,
      walDirectoryAvailable: walDirectory.available,
      walDirectoryFiles: walDirectory.files ?? 0,
      walDirectoryBytes: walDirectory.bytes ?? 0,
      walArchiverStatus: archiver.status,
      walArchiverUnresolvedFailure: archiver.unresolvedFailure,
      tablespaces: tablespaces.length,
      clusterTablespaceBytes: tablespaces.reduce((sum, tablespace) => sum + tablespace.bytes, 0),
      tablespaceFreeBytesAvailable: false
    },
    settings,
    replicationSlots: { summary: slotSummary, slots, available: !slotsResult.unavailable, error: slotsResult.error },
    walDirectory,
    archiver: { ...archiver, available: !archiverResult.unavailable, error: archiverResult.error },
    durability,
    efficiency,
    tablespaces: { available: !tablespacesResult.unavailable, tablespaces, error: tablespacesResult.error }
  };
}
