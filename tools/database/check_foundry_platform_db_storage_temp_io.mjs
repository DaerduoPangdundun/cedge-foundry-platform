const BLOCK_BYTES = 8192;

export const defaultPostgresTempIoThresholds = {
  warningTotalWrittenBytesPerHour: 1024 ** 3,
  criticalTotalWrittenBytesPerHour: 5 * 1024 ** 3,
  warningQueryWrittenBytesPerHour: 512 * 1024 ** 2,
  criticalQueryWrittenBytesPerHour: 2 * 1024 ** 3,
  warningWrittenBytesPerCall: 64 * 1024 ** 2,
  criticalWrittenBytesPerCall: 256 * 1024 ** 2,
  minimumCallsForPerCallGate: 5,
  minimumDatabaseObservationHours: 0.25,
  attributionWindowAlignmentToleranceMs: 5 * 60 * 1000
};

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

function ratio(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : null;
}

export function postgresSettingBytes(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const normalized = String(value).trim();
  if (normalized === "-1") return -1;
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(B|kB|MB|GB|TB)?$/iu);
  if (!match) return null;
  const multipliers = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 };
  const multiplier = multipliers[String(match[2] ?? "b").toLowerCase()] ?? 1;
  return Math.round(Number(match[1]) * multiplier);
}

function statusFromSeverities(severities) {
  if (severities.includes("critical")) return "critical";
  if (severities.includes("attention")) return "attention";
  return "ok";
}

export function classifyPostgresTempIoQuery(query) {
  const normalized = String(query ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const write = normalized.match(/\b(insert\s+into|update|delete\s+from)\s+(?:only\s+)?(?:"?public"?\.)?"?(platform_[a-z0-9_]+)/i);
  if (write) {
    return {
      operation: write[1].replace(/\s+/g, "_").toLowerCase(),
      relation: write[2].toLowerCase()
    };
  }
  const relation = normalized.match(/\b(platform_[a-z0-9_]+)\b/i)?.[1]?.toLowerCase();
  return {
    operation: normalized.startsWith("select ") || normalized.startsWith("with ") ? "select" : "other",
    relation: relation ?? "unclassified"
  };
}

export function normalizePostgresTempIoStatement(row, thresholds = defaultPostgresTempIoThresholds) {
  const calls = numberValue(row.calls);
  const tempReadBlocks = numberValue(row.temp_blks_read);
  const tempWrittenBlocks = numberValue(row.temp_blks_written);
  const tempReadBytes = tempReadBlocks * BLOCK_BYTES;
  const tempWrittenBytes = tempWrittenBlocks * BLOCK_BYTES;
  const statsAgeHours = Math.max(0, numberValue(row.stats_age_hours));
  const tempWrittenBytesPerHour = statsAgeHours > 0 ? tempWrittenBytes / statsAgeHours : null;
  const tempWrittenBytesPerCall = calls > 0 ? tempWrittenBytes / calls : null;
  const reasons = [];
  const severities = [];
  if (tempWrittenBytesPerHour !== null) {
    if (tempWrittenBytesPerHour >= thresholds.criticalQueryWrittenBytesPerHour) {
      reasons.push("critical_query_temp_bytes_per_hour");
      severities.push("critical");
    } else if (tempWrittenBytesPerHour >= thresholds.warningQueryWrittenBytesPerHour) {
      reasons.push("query_temp_bytes_per_hour");
      severities.push("attention");
    }
  }
  if (calls >= thresholds.minimumCallsForPerCallGate && tempWrittenBytesPerCall !== null) {
    if (tempWrittenBytesPerCall >= thresholds.criticalWrittenBytesPerCall) {
      reasons.push("critical_query_temp_bytes_per_call");
      severities.push("critical");
    } else if (tempWrittenBytesPerCall >= thresholds.warningWrittenBytesPerCall) {
      reasons.push("query_temp_bytes_per_call");
      severities.push("attention");
    }
  }
  const classification = classifyPostgresTempIoQuery(row.query);
  return {
    queryId: row.query_id === null || row.query_id === undefined ? undefined : String(row.query_id),
    queryRole: row.query_role === null || row.query_role === undefined ? undefined : String(row.query_role),
    ...classification,
    status: statusFromSeverities(severities),
    reasons,
    calls,
    rows: numberValue(row.rows),
    statsSince: nullableIso(row.stats_since),
    statsAgeHours,
    tempReadBlocks,
    tempWrittenBlocks,
    tempReadBytes,
    tempWrittenBytes,
    tempWrittenBytesPerCall,
    tempWrittenBytesPerHour,
    tempReadTimeMs: numberValue(row.temp_blk_read_time),
    tempWriteTimeMs: numberValue(row.temp_blk_write_time),
    totalExecMs: numberValue(row.total_exec_time)
  };
}

export function summarizePostgresTempIo({ database, statements, available, error }, thresholds = defaultPostgresTempIoThresholds) {
  const databaseTempFiles = numberValue(database?.temp_files);
  const databaseTempBytes = numberValue(database?.temp_bytes);
  const observationStartedAt = nullableIso(database?.observation_started_at);
  const observationAgeHours = observationStartedAt && database?.observation_age_hours != null
    ? Math.max(0, numberValue(database.observation_age_hours))
    : null;
  const minimumDatabaseObservationHours = Math.max(
    0,
    numberValue(
      thresholds.minimumDatabaseObservationHours,
      defaultPostgresTempIoThresholds.minimumDatabaseObservationHours
    )
  );
  const databaseTempBytesPerHour = observationAgeHours !== null && observationAgeHours >= minimumDatabaseObservationHours
    ? databaseTempBytes / observationAgeHours
    : null;
  const statementTempWrittenBytes = numberValue(statements[0]?.total_temp_written_bytes);
  const statementStatsAgeHours = Math.max(0, numberValue(statements[0]?.total_stats_age_hours));
  const normalizedStatements = statements.map((row) => normalizePostgresTempIoStatement(row, thresholds));
  const statementTempWrittenBytesPerHour = normalizedStatements.length
    ? normalizedStatements.reduce((total, statement) => total + (statement.tempWrittenBytesPerHour ?? 0), 0)
    : null;
  const statementStatsStartedAt = nullableIso(statements[0]?.total_stats_started_at);
  const observationStartedAtMs = Date.parse(observationStartedAt ?? "");
  const statementStatsStartedAtMs = Date.parse(statementStatsStartedAt ?? "");
  const statementAttributionWindowSkewMs = Number.isFinite(observationStartedAtMs) && Number.isFinite(statementStatsStartedAtMs)
    ? Math.abs(observationStartedAtMs - statementStatsStartedAtMs)
    : undefined;
  const attributionWindowAlignmentToleranceMs = Number.isFinite(Number(thresholds.attributionWindowAlignmentToleranceMs))
    ? Math.max(0, Number(thresholds.attributionWindowAlignmentToleranceMs))
    : defaultPostgresTempIoThresholds.attributionWindowAlignmentToleranceMs;
  const statementAttributionAvailable = Number.isFinite(statementAttributionWindowSkewMs)
    && statementAttributionWindowSkewMs <= attributionWindowAlignmentToleranceMs
    && databaseTempBytes > 0;
  const attentionStatements = normalizedStatements.filter((statement) => statement.status === "attention");
  const criticalStatements = normalizedStatements.filter((statement) => statement.status === "critical");
  const reasons = [];
  const severities = normalizedStatements.flatMap((statement) => statement.status === "ok" ? [] : [statement.status]);
  const workMemBytes = postgresSettingBytes(database?.work_mem);
  const tempFileLimitBytes = postgresSettingBytes(database?.temp_file_limit);
  const logTempFilesBytes = postgresSettingBytes(database?.log_temp_files);
  if (tempFileLimitBytes === -1) {
    reasons.push("temp_file_limit_unbounded");
    severities.push("attention");
  }
  if (logTempFilesBytes === -1) {
    reasons.push("temp_file_logging_disabled");
    severities.push("attention");
  }
  if (databaseTempBytesPerHour !== null) {
    if (databaseTempBytesPerHour >= thresholds.criticalTotalWrittenBytesPerHour) {
      reasons.push("critical_database_temp_bytes_per_hour");
      severities.push("critical");
    } else if (databaseTempBytesPerHour >= thresholds.warningTotalWrittenBytesPerHour) {
      reasons.push("database_temp_bytes_per_hour");
      severities.push("attention");
    }
  }
  if (statementTempWrittenBytesPerHour !== null) {
    if (statementTempWrittenBytesPerHour >= thresholds.criticalTotalWrittenBytesPerHour) {
      reasons.push("critical_total_statement_temp_bytes_per_hour");
      severities.push("critical");
    } else if (statementTempWrittenBytesPerHour >= thresholds.warningTotalWrittenBytesPerHour) {
      reasons.push("total_statement_temp_bytes_per_hour");
      severities.push("attention");
    }
  }
  const effectiveStatus = statusFromSeverities(severities);
  return {
    status: available ? effectiveStatus : "unavailable",
    effectiveStatus,
    summary: {
      status: available ? effectiveStatus : "unavailable",
      effectiveStatus,
      available: Boolean(available),
      reasons: [
        ...(!available ? ["pg_stat_statements_unavailable"] : []),
        ...reasons
      ],
      workMemBytes,
      tempFileLimitBytes,
      logTempFilesBytes,
      databaseTempFiles,
      databaseTempBytes,
      databaseTempBytesPerHour,
      observationStartedAt,
      observationAgeHours,
      minimumDatabaseObservationHours,
      statementTempWrittenBytes,
      statementStatsAgeHours,
      statementStatsStartedAt,
      statementTempWrittenBytesPerHour,
      statementAttributionAvailable,
      statementAttributionWindowSkewMs,
      attributionWindowAlignmentToleranceMs,
      statementAttributionReason: statementAttributionAvailable
        ? undefined
        : !Number.isFinite(statementAttributionWindowSkewMs)
          ? "temp_io_attribution_window_unavailable"
          : statementAttributionWindowSkewMs > attributionWindowAlignmentToleranceMs
            ? "temp_io_attribution_windows_misaligned"
            : "temp_io_database_total_empty",
      statementAttributedRatio: statementAttributionAvailable
        ? ratio(statementTempWrittenBytes, databaseTempBytes)
        : null,
      contributorCount: normalizedStatements.length,
      attentionStatements: attentionStatements.length,
      criticalStatements: criticalStatements.length,
      ...(error ? { error: error instanceof Error ? error.message : String(error) } : {})
    },
    statements: normalizedStatements
  };
}

function quoteIdentifier(identifier) {
  return `"${String(identifier).replaceAll('"', '""')}"`;
}

const tempIoOptionalQuerySavepoint = "foundry_temp_io_optional_query";

async function runOptionalTempIoQuery(client, query, params, useTransactionSavepoint) {
  if (!useTransactionSavepoint) return await client.query(query, params);
  await client.query(`savepoint ${tempIoOptionalQuerySavepoint}`);
  try {
    const result = await client.query(query, params);
    await client.query(`release savepoint ${tempIoOptionalQuerySavepoint}`);
    return result;
  } catch (error) {
    try {
      await client.query(`rollback to savepoint ${tempIoOptionalQuerySavepoint}`);
      await client.query(`release savepoint ${tempIoOptionalQuerySavepoint}`);
    } catch (recoveryError) {
      throw new AggregateError(
        [error, recoveryError],
        "pg_stat_statements query failed and its transaction savepoint could not be recovered"
      );
    }
    throw error;
  }
}

export async function readPostgresTempIo(client, options = {}) {
  const limit = Math.max(1, Math.min(Number(options.limit ?? 20), 100));
  const databaseResult = await client.query(
    `select temp_files::bigint,
            temp_bytes::bigint,
            current_setting('work_mem') as work_mem,
            current_setting('temp_file_limit') as temp_file_limit,
            current_setting('log_temp_files') as log_temp_files,
            stats_reset as observation_started_at,
            extract(epoch from current_timestamp - stats_reset) / 3600.0 as observation_age_hours
     from pg_stat_database
     where datname = current_database()`
  );
  const extension = await client.query(
    `select extnamespace::regnamespace::text as schema_name,
            current_setting('shared_preload_libraries', true) as shared_preload_libraries
       from pg_extension
      where extname = 'pg_stat_statements'`
  );
  const schemaName = extension.rows[0]?.schema_name;
  const preloadedLibraries = String(extension.rows[0]?.shared_preload_libraries ?? "")
    .split(",")
    .map((library) => library.trim().toLowerCase())
    .filter(Boolean);
  if (!schemaName || !preloadedLibraries.includes("pg_stat_statements")) {
    return summarizePostgresTempIo({
      database: databaseResult.rows[0],
      statements: [],
      available: false,
      ...(!schemaName ? {} : { error: new Error("pg_stat_statements is installed but not preloaded") })
    });
  }
  try {
    const viewName = `${quoteIdentifier(schemaName)}.${quoteIdentifier("pg_stat_statements")}`;
    const result = await runOptionalTempIoQuery(
      client,
      `with scoped as (
         select statements.queryid::text as query_id,
                query_role.rolname as query_role,
                statements.calls::bigint,
                statements.rows::bigint,
                statements.total_exec_time::double precision,
                statements.temp_blks_read::bigint,
                statements.temp_blks_written::bigint,
                statements.temp_blk_read_time::double precision,
                statements.temp_blk_write_time::double precision,
                nullif(to_jsonb(statements) ->> 'stats_since', '')::timestamptz as stats_since,
                extract(epoch from current_timestamp - nullif(to_jsonb(statements) ->> 'stats_since', '')::timestamptz) / 3600.0 as stats_age_hours,
                statements.query
         from ${viewName} statements
         join pg_catalog.pg_roles query_role on query_role.oid = statements.userid
         where statements.dbid = (select oid from pg_database where datname = current_database())
           and not query_role.rolsuper
           and statements.temp_blks_written > 0
           and statements.query ilike '%platform_%'
           and lower(ltrim(statements.query)) not like 'explain %'
           and lower(ltrim(statements.query)) not like '/* foundry-db-diagnostic:%'
       )
       select scoped.*,
              sum(temp_blks_written) over () * current_setting('block_size')::bigint as total_temp_written_bytes,
              min(stats_since) over () as total_stats_started_at,
              extract(epoch from current_timestamp - min(stats_since) over ()) / 3600.0 as total_stats_age_hours
       from scoped
       order by temp_blks_written desc, total_exec_time desc
       limit $1`,
      [limit],
      options.transactionSavepoint === true
    );
    return summarizePostgresTempIo({
      database: databaseResult.rows[0],
      statements: result.rows,
      available: true
    }, options.thresholds);
  } catch (error) {
    return summarizePostgresTempIo({
      database: databaseResult.rows[0],
      statements: [],
      available: false,
      error
    }, options.thresholds);
  }
}
