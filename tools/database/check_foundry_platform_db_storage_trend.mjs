import { readdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { defaultDockerStorageThresholds } from "./check_foundry_platform_db_storage_docker.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

const HOUR_MS = 60 * 60 * 1000;
const DAY_HOURS = 24;
const legacyWatchedStorageMetric = "watched_relation_bytes_v1";

export const defaultStorageTrendOptions = {
  snapshotDirs: [
    "artifacts/db-scale-snapshots",
    "artifacts/db-scale-evidence/snapshots"
  ],
  sampleLimit: 64,
  minimumSamples: 3,
  minimumSpanHours: 6,
  minimumIntervalMinutes: 15,
  minimumTempSpanHours: 1,
  minimumIoSpanHours: 1,
  minimumIoOperations: 1000,
  minimumDiskSamples: 3,
  minimumDiskSpanHours: 6,
  minimumDockerSamples: 3,
  minimumDockerSpanHours: 1,
  maxSampleAgeHours: 36,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  maxReportBytes: 16 * 1024 * 1024,
  tableLimit: 250,
  contributorLimit: 10,
  reclaimMinimumBytes: 4 * 1024 * 1024,
  reclaimMinimumRatio: 0.05,
  warningGrowthBytesPerDay: 1024 * 1024 * 1024,
  criticalGrowthBytesPerDay: 5 * 1024 * 1024 * 1024,
  warningTempBytesPerDay: 10 * 1024 * 1024 * 1024,
  criticalTempBytesPerDay: 50 * 1024 * 1024 * 1024,
  warningIntervalIoMs: 20,
  criticalIntervalIoMs: 50,
  warningDiskForecastDays: 14,
  criticalDiskForecastDays: 3,
  warningDiskAvailableRatio: 0.15,
  criticalDiskAvailableRatio: 0.05,
  warningDiskAvailableBytes: 20 * 1024 * 1024 * 1024,
  criticalDiskAvailableBytes: 5 * 1024 * 1024 * 1024,
  warningDockerGrowthBytesPerDay: 5 * 1024 * 1024 * 1024,
  criticalDockerGrowthBytesPerDay: 25 * 1024 * 1024 * 1024,
  warningDockerExternalDanglingBytes: defaultDockerStorageThresholds.warningExternalDanglingBytes,
  criticalDockerExternalDanglingBytes: defaultDockerStorageThresholds.criticalExternalDanglingBytes,
  warningDockerFoundryDanglingBytes: defaultDockerStorageThresholds.warningFoundryDanglingBytes,
  criticalDockerFoundryDanglingBytes: defaultDockerStorageThresholds.criticalFoundryDanglingBytes
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL storage growth trend",
    "",
    "Usage:",
    "  npm run db:storage:trend",
    "  npm run db:storage:trend -- --strict",
    "  npm run db:storage:trend -- --snapshot-dir artifacts/db-scale-evidence/snapshots",
    "  npm run db:storage:trend -- --minimum-span-hours 24 --max-sample-age-hours 48",
    "  npm run db:storage:trend -- --minimum-temp-span-hours 1 --warning-temp-bytes-per-day 10737418240",
    "  npm run db:storage:trend -- --minimum-io-span-hours 1 --minimum-io-operations 1000",
    "  npm run db:storage:trend -- --minimum-disk-span-hours 24 --warning-disk-forecast-days 14",
    "  npm run db:storage:trend -- --minimum-docker-span-hours 6 --warning-docker-growth-bytes-per-day 5368709120",
    "  npm run db:storage:trend -- --table-limit 250 --contributor-limit 10",
    "  npm run db:storage:trend:help",
    "  npm run db:storage:trend:test",
    "",
    "Behavior:",
    "  Reads a bounded number of existing scale-snapshot reports; it never connects to or mutates PostgreSQL.",
    "  Separates physical reclaim drops from post-reclaim growth so compaction does not corrupt the growth slope.",
    "  Reports insufficient evidence without failing unless samples are missing, stale, malformed, or growth crosses a configured threshold.",
    "",
    "Exit codes:",
    "  0  Trend check completed; with --strict, status is ok.",
    "  1  The check failed, or --strict found attention/critical evidence."
  ].join("\n"));
}

function numberArg(args, name, fallback, max) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isFinite(value) || value < 0) return fallback;
  return Math.min(value, max);
}

function repeatedStringArg(args, name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== name) continue;
    const value = args[index + 1];
    if (typeof value === "string" && value.trim()) values.push(value.trim());
  }
  return values;
}

export function parseStorageTrendArgs(args) {
  const snapshotDirs = repeatedStringArg(args, "--snapshot-dir");
  return {
    strict: args.includes("--strict"),
    snapshotDirs: snapshotDirs.length ? snapshotDirs : [...defaultStorageTrendOptions.snapshotDirs],
    sampleLimit: Math.max(1, Math.floor(numberArg(args, "--limit", defaultStorageTrendOptions.sampleLimit, 1000))),
    minimumSamples: Math.max(2, Math.floor(numberArg(args, "--minimum-samples", defaultStorageTrendOptions.minimumSamples, 100))),
    minimumSpanHours: numberArg(args, "--minimum-span-hours", defaultStorageTrendOptions.minimumSpanHours, 24 * 365),
    minimumIntervalMinutes: numberArg(args, "--minimum-interval-minutes", defaultStorageTrendOptions.minimumIntervalMinutes, 24 * 60),
    minimumTempSpanHours: numberArg(args, "--minimum-temp-span-hours", defaultStorageTrendOptions.minimumTempSpanHours, 24 * 365),
    minimumIoSpanHours: numberArg(args, "--minimum-io-span-hours", defaultStorageTrendOptions.minimumIoSpanHours, 24 * 365),
    minimumIoOperations: Math.max(1, Math.floor(numberArg(args, "--minimum-io-operations", defaultStorageTrendOptions.minimumIoOperations, Number.MAX_SAFE_INTEGER))),
    minimumDiskSamples: Math.max(2, Math.floor(numberArg(args, "--minimum-disk-samples", defaultStorageTrendOptions.minimumDiskSamples, 100))),
    minimumDiskSpanHours: numberArg(args, "--minimum-disk-span-hours", defaultStorageTrendOptions.minimumDiskSpanHours, 24 * 365),
    minimumDockerSamples: Math.max(2, Math.floor(numberArg(args, "--minimum-docker-samples", defaultStorageTrendOptions.minimumDockerSamples, 100))),
    minimumDockerSpanHours: numberArg(args, "--minimum-docker-span-hours", defaultStorageTrendOptions.minimumDockerSpanHours, 24 * 365),
    maxSampleAgeHours: numberArg(args, "--max-sample-age-hours", defaultStorageTrendOptions.maxSampleAgeHours, 24 * 365),
    clockSkewToleranceMs: numberArg(args, "--clock-skew-tolerance-minutes", defaultStorageTrendOptions.clockSkewToleranceMs / 60_000, 60) * 60_000,
    maxReportBytes: Math.floor(numberArg(args, "--max-report-bytes", defaultStorageTrendOptions.maxReportBytes, 256 * 1024 * 1024)),
    tableLimit: Math.max(1, Math.floor(numberArg(args, "--table-limit", defaultStorageTrendOptions.tableLimit, 250))),
    contributorLimit: Math.max(1, Math.floor(numberArg(args, "--contributor-limit", defaultStorageTrendOptions.contributorLimit, 50))),
    reclaimMinimumBytes: Math.floor(numberArg(args, "--reclaim-minimum-bytes", defaultStorageTrendOptions.reclaimMinimumBytes, Number.MAX_SAFE_INTEGER)),
    reclaimMinimumRatio: numberArg(args, "--reclaim-minimum-ratio", defaultStorageTrendOptions.reclaimMinimumRatio, 1),
    warningGrowthBytesPerDay: numberArg(args, "--warning-growth-bytes-per-day", defaultStorageTrendOptions.warningGrowthBytesPerDay, Number.MAX_SAFE_INTEGER),
    criticalGrowthBytesPerDay: numberArg(args, "--critical-growth-bytes-per-day", defaultStorageTrendOptions.criticalGrowthBytesPerDay, Number.MAX_SAFE_INTEGER),
    warningTempBytesPerDay: numberArg(args, "--warning-temp-bytes-per-day", defaultStorageTrendOptions.warningTempBytesPerDay, Number.MAX_SAFE_INTEGER),
    criticalTempBytesPerDay: numberArg(args, "--critical-temp-bytes-per-day", defaultStorageTrendOptions.criticalTempBytesPerDay, Number.MAX_SAFE_INTEGER),
    warningIntervalIoMs: numberArg(args, "--warning-interval-io-ms", defaultStorageTrendOptions.warningIntervalIoMs, 60_000),
    criticalIntervalIoMs: numberArg(args, "--critical-interval-io-ms", defaultStorageTrendOptions.criticalIntervalIoMs, 60_000),
    warningDiskForecastDays: numberArg(args, "--warning-disk-forecast-days", defaultStorageTrendOptions.warningDiskForecastDays, 3650),
    criticalDiskForecastDays: numberArg(args, "--critical-disk-forecast-days", defaultStorageTrendOptions.criticalDiskForecastDays, 3650),
    warningDiskAvailableRatio: numberArg(args, "--warning-disk-available-ratio", defaultStorageTrendOptions.warningDiskAvailableRatio, 1),
    criticalDiskAvailableRatio: numberArg(args, "--critical-disk-available-ratio", defaultStorageTrendOptions.criticalDiskAvailableRatio, 1),
    warningDiskAvailableBytes: numberArg(args, "--warning-disk-available-bytes", defaultStorageTrendOptions.warningDiskAvailableBytes, Number.MAX_SAFE_INTEGER),
    criticalDiskAvailableBytes: numberArg(args, "--critical-disk-available-bytes", defaultStorageTrendOptions.criticalDiskAvailableBytes, Number.MAX_SAFE_INTEGER),
    warningDockerGrowthBytesPerDay: numberArg(args, "--warning-docker-growth-bytes-per-day", defaultStorageTrendOptions.warningDockerGrowthBytesPerDay, Number.MAX_SAFE_INTEGER),
    criticalDockerGrowthBytesPerDay: numberArg(args, "--critical-docker-growth-bytes-per-day", defaultStorageTrendOptions.criticalDockerGrowthBytesPerDay, Number.MAX_SAFE_INTEGER),
    warningDockerExternalDanglingBytes: numberArg(args, "--warning-docker-external-dangling-bytes", defaultStorageTrendOptions.warningDockerExternalDanglingBytes, Number.MAX_SAFE_INTEGER),
    criticalDockerExternalDanglingBytes: numberArg(args, "--critical-docker-external-dangling-bytes", defaultStorageTrendOptions.criticalDockerExternalDanglingBytes, Number.MAX_SAFE_INTEGER),
    warningDockerFoundryDanglingBytes: numberArg(args, "--warning-docker-foundry-dangling-bytes", defaultStorageTrendOptions.warningDockerFoundryDanglingBytes, Number.MAX_SAFE_INTEGER),
    criticalDockerFoundryDanglingBytes: numberArg(args, "--critical-docker-foundry-dangling-bytes", defaultStorageTrendOptions.criticalDockerFoundryDanglingBytes, Number.MAX_SAFE_INTEGER)
  };
}

function finiteNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function normalizedTableStorage(summary, limit) {
  return (Array.isArray(summary?.tableStorage) ? summary.tableStorage : [])
    .filter((table) => typeof table?.table === "string" && finiteNumber(table.totalBytes) !== undefined)
    .map((table) => ({
      table: table.table,
      area: typeof table.area === "string" ? table.area : "unknown",
      rowEstimate: finiteNumber(table.rowEstimate) ?? 0,
      tableBytes: finiteNumber(table.tableBytes) ?? 0,
      indexBytes: finiteNumber(table.indexBytes) ?? 0,
      totalBytes: finiteNumber(table.totalBytes) ?? 0
    }))
    .sort((left, right) => right.totalBytes - left.totalBytes || left.table.localeCompare(right.table))
    .slice(0, limit);
}

export function storageTrendSampleFromScaleSnapshot(report, sourcePath = undefined, options = {}) {
  const checkedAt = typeof report?.checkedAt === "string" ? report.checkedAt : undefined;
  const checkedAtMs = Date.parse(checkedAt ?? "");
  const storage = report?.results?.find((result) => result?.id === "storage");
  const summary = storage?.summary;
  const databaseBytes = finiteNumber(summary?.databaseBytes);
  const totalBytes = databaseBytes ?? finiteNumber(summary?.totalBytes);
  if (!Number.isFinite(checkedAtMs) || totalBytes === undefined) return undefined;
  return {
    checkedAt,
    checkedAtMs,
    status: storage?.status ?? summary?.status ?? "unknown",
    rowEstimate: finiteNumber(summary?.rowEstimate) ?? 0,
    tableBytes: finiteNumber(summary?.tableBytes) ?? 0,
    indexBytes: finiteNumber(summary?.indexBytes) ?? 0,
    totalBytes,
    metric: databaseBytes !== undefined
      ? typeof summary?.storageMetric === "string" ? summary.storageMetric : "database_physical_bytes_v1"
      : legacyWatchedStorageMetric,
    databaseBytes,
    userRelationBytes: finiteNumber(summary?.userRelationBytes),
    databaseOverheadBytes: finiteNumber(summary?.databaseOverheadBytes),
    tempFiles: finiteNumber(summary?.tempFiles),
    tempBytes: finiteNumber(summary?.tempBytes),
    statsReset: typeof summary?.statsReset === "string" ? summary.statsReset : undefined,
    hostDiskSource: typeof summary?.hostDiskSource === "string" ? summary.hostDiskSource : undefined,
    hostDiskTotalBytes: finiteNumber(summary?.hostDiskTotalBytes),
    hostDiskAvailableBytes: finiteNumber(summary?.hostDiskAvailableBytes),
    hostDiskAvailableRatio: finiteNumber(summary?.hostDiskAvailableRatio),
    hostInodeAvailableRatio: finiteNumber(summary?.hostInodeAvailableRatio),
    hostBackingDiskSource: typeof summary?.hostBackingDiskSource === "string" ? summary.hostBackingDiskSource : undefined,
    hostBackingDiskTotalBytes: finiteNumber(summary?.hostBackingDiskTotalBytes),
    hostBackingDiskAvailableBytes: finiteNumber(summary?.hostBackingDiskAvailableBytes),
    hostBackingDiskAvailableRatio: finiteNumber(summary?.hostBackingDiskAvailableRatio),
    dockerStorageStatus: ["ok", "attention", "critical"].includes(summary?.dockerStorageStatus)
      ? summary.dockerStorageStatus
      : undefined,
    dockerVolumeBytes: finiteNumber(summary?.dockerVolumeBytes),
    dockerReclaimableVolumeBytes: finiteNumber(summary?.dockerReclaimableVolumeBytes),
    dockerExternalDanglingVolumeBytes: finiteNumber(summary?.dockerExternalDanglingVolumeBytes),
    dockerFoundryDanglingVolumeBytes: finiteNumber(summary?.dockerFoundryDanglingVolumeBytes),
    ioStatsReset: typeof summary?.ioStatsReset === "string" ? summary.ioStatsReset : undefined,
    ioReads: finiteNumber(summary?.ioReads),
    ioReadBytes: finiteNumber(summary?.ioReadBytes),
    ioReadTimeMs: finiteNumber(summary?.ioReadTimeMs),
    ioWrites: finiteNumber(summary?.ioWrites),
    ioWriteBytes: finiteNumber(summary?.ioWriteBytes),
    ioWriteTimeMs: finiteNumber(summary?.ioWriteTimeMs),
    ioFsyncs: finiteNumber(summary?.ioFsyncs),
    ioFsyncTimeMs: finiteNumber(summary?.ioFsyncTimeMs),
    tables: normalizedTableStorage(summary, options.tableLimit ?? defaultStorageTrendOptions.tableLimit),
    sourcePath
  };
}

async function candidateReportPaths(snapshotDir, sampleLimit) {
  const resolvedDir = resolve(snapshotDir);
  try {
    const entries = await readdir(resolvedDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith("-scale-snapshot.json"))
      .map((entry) => resolve(resolvedDir, entry.name))
      .sort()
      .slice(-sampleLimit);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

export async function readStorageTrendSamples(options = {}) {
  const resolved = { ...defaultStorageTrendOptions, ...options };
  const perDirectoryLimit = Math.max(1, resolved.sampleLimit);
  const paths = (await Promise.all(
    resolved.snapshotDirs.map((dir) => candidateReportPaths(dir, perDirectoryLimit))
  )).flat();
  const samples = [];
  const skipped = [];
  for (const path of paths.slice(-resolved.sampleLimit * resolved.snapshotDirs.length)) {
    try {
      const metadata = await stat(path);
      if (metadata.size > resolved.maxReportBytes) {
        skipped.push({ path, reason: "report_too_large", bytes: metadata.size });
        continue;
      }
      const report = JSON.parse(await readFile(path, "utf8"));
      const sample = storageTrendSampleFromScaleSnapshot(report, path, resolved);
      if (sample) samples.push(sample);
      else skipped.push({ path, reason: "storage_sample_missing" });
    } catch (error) {
      skipped.push({ path, reason: "report_read_failed", message: error instanceof Error ? error.message : String(error) });
    }
  }
  const byTimestamp = new Map();
  for (const sample of samples) byTimestamp.set(sample.checkedAt, sample);
  return {
    samples: [...byTimestamp.values()].sort((left, right) => left.checkedAtMs - right.checkedAtMs).slice(-resolved.sampleLimit),
    skipped,
    scannedReports: paths.length
  };
}

function rounded(value) {
  return Number.isFinite(value) ? Math.round(value) : 0;
}

function roundedRate(value) {
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0;
}

function tableGrowthAttribution(epochSamples, contributorLimit) {
  const tableSamples = epochSamples.filter((sample) => Array.isArray(sample.tables) && sample.tables.length > 0);
  if (tableSamples.length < 2) {
    return {
      tableBaselineCheckedAt: tableSamples[0]?.checkedAt,
      tableLatestCheckedAt: tableSamples.at(-1)?.checkedAt,
      comparableTables: 0,
      newlyObservedTables: [],
      noLongerObservedTables: [],
      topGrowingTables: [],
      topReclaimedTables: []
    };
  }
  const baseline = tableSamples[0];
  const latest = tableSamples.at(-1);
  const baselineByName = new Map(baseline.tables.map((table) => [table.table, table]));
  const latestByName = new Map(latest.tables.map((table) => [table.table, table]));
  const comparable = [];
  const newlyObserved = [];
  for (const table of latest.tables) {
    const before = baselineByName.get(table.table);
    if (!before) {
      newlyObserved.push({ table: table.table, area: table.area, totalBytes: table.totalBytes });
      continue;
    }
    comparable.push({
      table: table.table,
      area: table.area,
      baselineTotalBytes: before.totalBytes,
      latestTotalBytes: table.totalBytes,
      deltaBytes: table.totalBytes - before.totalBytes,
      baselineRows: before.rowEstimate,
      latestRows: table.rowEstimate,
      rowDelta: table.rowEstimate - before.rowEstimate
    });
  }
  const noLongerObserved = baseline.tables
    .filter((table) => !latestByName.has(table.table))
    .map((table) => ({ table: table.table, area: table.area, totalBytes: table.totalBytes }));
  return {
    tableBaselineCheckedAt: baseline.checkedAt,
    tableLatestCheckedAt: latest.checkedAt,
    comparableTables: comparable.length,
    newlyObservedTables: newlyObserved.slice(0, contributorLimit),
    noLongerObservedTables: noLongerObserved.slice(0, contributorLimit),
    topGrowingTables: comparable
      .filter((table) => table.deltaBytes > 0)
      .sort((left, right) => right.deltaBytes - left.deltaBytes || left.table.localeCompare(right.table))
      .slice(0, contributorLimit),
    topReclaimedTables: comparable
      .filter((table) => table.deltaBytes < 0)
      .sort((left, right) => left.deltaBytes - right.deltaBytes || left.table.localeCompare(right.table))
      .slice(0, contributorLimit)
      .map((table) => ({ ...table, reclaimedBytes: -table.deltaBytes }))
  };
}

function monotonicCounterEpoch(samples, primaryField, counterFields, resetField) {
  const counterSamples = samples.filter((sample) => Number.isFinite(sample?.[primaryField]));
  let startIndex = Math.max(0, counterSamples.length - 1);
  let resetObserved = false;
  for (let index = counterSamples.length - 1; index > 0; index -= 1) {
    const from = counterSamples[index - 1];
    const to = counterSamples[index];
    const resetChanged = from?.[resetField] !== to?.[resetField];
    const counterDecreased = counterFields.some((field) => (
      Number.isFinite(from?.[field]) && Number.isFinite(to?.[field]) && from[field] > to[field]
    ));
    if (resetChanged || counterDecreased) {
      resetObserved = true;
      break;
    }
    startIndex = index - 1;
  }
  return {
    available: counterSamples.length > 0,
    resetObserved,
    samples: counterSamples.slice(startIndex)
  };
}

function counterDelta(samples, field) {
  if (samples.length < 2) return 0;
  const first = samples[0]?.[field];
  const last = samples.at(-1)?.[field];
  return Number.isFinite(first) && Number.isFinite(last) ? Math.max(0, last - first) : 0;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function analyzeDiskAvailability(samples, fields, options) {
  const diskSamples = samples.filter((sample) => (
    typeof sample?.[fields.source] === "string" &&
    Number.isFinite(sample?.[fields.total]) && sample[fields.total] > 0 &&
    Number.isFinite(sample?.[fields.available]) && sample[fields.available] >= 0
  ));
  if (!diskSamples.length) {
    return { status: "unavailable", available: false, samples: 0 };
  }
  const latest = diskSamples.at(-1);
  const latestTotal = latest[fields.total];
  const epoch = [latest];
  for (let index = diskSamples.length - 2; index >= 0; index -= 1) {
    const sample = diskSamples[index];
    const capacityDrift = Math.abs(sample[fields.total] - latestTotal) / latestTotal;
    if (sample[fields.source] !== latest[fields.source] || capacityDrift > 0.01) break;
    epoch.unshift(sample);
  }
  const capacityEpochResetObserved = epoch.length < diskSamples.length;
  const spanHours = epoch.length > 1
    ? (epoch.at(-1).checkedAtMs - epoch[0].checkedAtMs) / HOUR_MS
    : 0;
  const pairRates = [];
  const minimumPairHours = options.minimumIntervalMinutes / 60;
  for (let fromIndex = 0; fromIndex < epoch.length - 1; fromIndex += 1) {
    for (let toIndex = fromIndex + 1; toIndex < epoch.length; toIndex += 1) {
      const durationHours = (epoch[toIndex].checkedAtMs - epoch[fromIndex].checkedAtMs) / HOUR_MS;
      if (durationHours < minimumPairHours) continue;
      pairRates.push((epoch[fromIndex][fields.available] - epoch[toIndex][fields.available]) / durationHours);
    }
  }
  const evidenceReady = epoch.length >= options.minimumDiskSamples
    && spanHours >= options.minimumDiskSpanHours
    && pairRates.length > 0;
  const consumptionBytesPerDay = evidenceReady ? Math.max(0, median(pairRates) * DAY_HOURS) : 0;
  const latestAvailableBytes = latest[fields.available];
  const warningTargetBytes = Math.max(latestTotal * options.warningDiskAvailableRatio, options.warningDiskAvailableBytes);
  const criticalTargetBytes = Math.max(latestTotal * options.criticalDiskAvailableRatio, options.criticalDiskAvailableBytes);
  const daysToWarning = consumptionBytesPerDay > 0
    ? Math.max(0, latestAvailableBytes - warningTargetBytes) / consumptionBytesPerDay
    : null;
  const daysToCritical = consumptionBytesPerDay > 0
    ? Math.max(0, latestAvailableBytes - criticalTargetBytes) / consumptionBytesPerDay
    : null;
  const status = evidenceReady && daysToCritical !== null && daysToCritical <= options.criticalDiskForecastDays
    ? "critical"
    : evidenceReady && daysToWarning !== null && daysToWarning <= options.warningDiskForecastDays
      ? "attention"
      : "ok";
  return {
    status: evidenceReady ? status : "insufficient",
    available: true,
    source: latest[fields.source],
    samples: epoch.length,
    spanHours,
    pairRates: pairRates.length,
    capacityEpochResetObserved,
    latestTotalBytes: latestTotal,
    latestAvailableBytes,
    latestAvailableRatio: latestAvailableBytes / latestTotal,
    consumptionBytesPerDay: rounded(consumptionBytesPerDay),
    warningTargetBytes: rounded(warningTargetBytes),
    criticalTargetBytes: rounded(criticalTargetBytes),
    daysToWarning: daysToWarning === null ? null : roundedRate(daysToWarning),
    daysToCritical: daysToCritical === null ? null : roundedRate(daysToCritical)
  };
}

function analyzeDockerByteTrend(samples, field, options) {
  const availableSamples = samples.filter((sample) => Number.isFinite(sample?.[field]));
  if (!availableSamples.length) {
    return { status: "unavailable", available: false, samples: 0 };
  }
  let lastReclaimIndex = 0;
  let reclaimEvents = 0;
  for (let index = 1; index < availableSamples.length; index += 1) {
    const from = availableSamples[index - 1];
    const to = availableSamples[index];
    const durationHours = (to.checkedAtMs - from.checkedAtMs) / HOUR_MS;
    if (durationHours <= 0) continue;
    const deltaBytes = to[field] - from[field];
    const reclaimThreshold = Math.max(options.reclaimMinimumBytes, from[field] * options.reclaimMinimumRatio);
    const reclaimed = deltaBytes <= -reclaimThreshold;
    if (reclaimed) {
      reclaimEvents += 1;
      lastReclaimIndex = index;
    }
  }
  const epoch = availableSamples.slice(lastReclaimIndex);
  const spanHours = epoch.length > 1
    ? (epoch.at(-1).checkedAtMs - epoch[0].checkedAtMs) / HOUR_MS
    : 0;
  const minimumPairHours = options.minimumIntervalMinutes / 60;
  const pairRates = [];
  for (let fromIndex = 0; fromIndex < epoch.length - 1; fromIndex += 1) {
    for (let toIndex = fromIndex + 1; toIndex < epoch.length; toIndex += 1) {
      const durationHours = (epoch[toIndex].checkedAtMs - epoch[fromIndex].checkedAtMs) / HOUR_MS;
      if (durationHours < minimumPairHours) continue;
      pairRates.push((epoch[toIndex][field] - epoch[fromIndex][field]) / durationHours);
    }
  }
  const evidenceReady = epoch.length >= options.minimumDockerSamples
    && spanHours >= options.minimumDockerSpanHours
    && pairRates.length > 0;
  const growthBytesPerDay = evidenceReady ? Math.max(0, median(pairRates) * DAY_HOURS) : 0;
  const netGrowthBytes = epoch.length > 1 ? epoch.at(-1)[field] - epoch[0][field] : 0;
  const rateStatus = growthBytesPerDay >= options.criticalDockerGrowthBytesPerDay
    ? "critical"
    : growthBytesPerDay >= options.warningDockerGrowthBytesPerDay
      ? "attention"
      : "ok";
  const movement = !evidenceReady
    ? reclaimEvents > 0 ? "reclaimed" : "insufficient"
    : growthBytesPerDay >= options.warningDockerGrowthBytesPerDay
      ? "growing"
      : netGrowthBytes === 0
        ? "static"
        : netGrowthBytes < 0 ? "declining" : "stable";
  return {
    status: evidenceReady ? rateStatus : "insufficient",
    available: true,
    movement,
    samples: epoch.length,
    totalSamples: availableSamples.length,
    spanHours,
    pairRates: pairRates.length,
    reclaimEvents,
    latestCheckedAt: epoch.at(-1).checkedAt,
    latestBytes: epoch.at(-1)[field],
    netGrowthBytes,
    growthBytesPerDay: rounded(growthBytesPerDay),
    warningGrowthBytesPerDay: options.warningDockerGrowthBytesPerDay,
    criticalGrowthBytesPerDay: options.criticalDockerGrowthBytesPerDay
  };
}

export function analyzeStorageTrend(rawSamples, options = {}) {
  const resolved = { ...defaultStorageTrendOptions, ...options };
  const includeDockerEvidence = options.includeDockerEvidence !== false;
  const includeDiskEvidence = options.includeDiskEvidence !== false;
  const nowMs = Date.parse(options.now ?? new Date().toISOString());
  const normalizedCandidates = [...new Map(
    rawSamples
      .filter((sample) => Number.isFinite(sample?.checkedAtMs) && Number.isFinite(sample?.totalBytes))
      .map((sample) => [sample.checkedAt, {
        ...sample,
        metric: typeof sample.metric === "string" ? sample.metric : legacyWatchedStorageMetric
      }])
  ).values()].sort((left, right) => left.checkedAtMs - right.checkedAtMs);
  const futureCutoffMs = Number.isFinite(nowMs) ? nowMs + resolved.clockSkewToleranceMs : Number.POSITIVE_INFINITY;
  const futureSamples = normalizedCandidates.filter((sample) => sample.checkedAtMs > futureCutoffMs);
  const normalizedSamples = normalizedCandidates
    .filter((sample) => sample.checkedAtMs <= futureCutoffMs)
    .slice(-resolved.sampleLimit);
  const latestFutureSample = futureSamples.at(-1);
  const maximumFutureSkewMs = latestFutureSample && Number.isFinite(nowMs)
    ? latestFutureSample.checkedAtMs - nowMs
    : 0;
  const findings = [];
  if (futureSamples.length > 0) {
    findings.push({ severity: "critical", code: "storage_trend_clock_skew_detected", message: "future storage snapshots were excluded from trend calculations" });
  }
  if (normalizedSamples.length === 0) {
    findings.push({ severity: futureSamples.length ? "critical" : "attention", code: "storage_trend_samples_missing", message: "no usable storage snapshot samples were found" });
    return {
      status: futureSamples.length ? "critical" : "attention",
      summary: {
        status: futureSamples.length ? "critical" : "attention",
        trendStatus: "missing",
        samples: 0,
        futureSamplesExcluded: futureSamples.length,
        latestFutureSampleCheckedAt: latestFutureSample?.checkedAt,
        latestFutureSkewMs: maximumFutureSkewMs,
        clockSkewToleranceMs: resolved.clockSkewToleranceMs,
        clockSkewCompliant: futureSamples.length === 0,
        findings
      },
      samples: [],
      intervals: []
    };
  }
  const metric = normalizedSamples.at(-1).metric;
  const samples = normalizedSamples.filter((sample) => sample.metric === metric);
  const incompatibleSamples = normalizedSamples.length - samples.length;

  const intervals = [];
  for (let index = 1; index < samples.length; index += 1) {
    const from = samples[index - 1];
    const to = samples[index];
    const durationHours = (to.checkedAtMs - from.checkedAtMs) / HOUR_MS;
    if (durationHours <= 0) continue;
    const deltaBytes = to.totalBytes - from.totalBytes;
    const reclaimThreshold = Math.max(resolved.reclaimMinimumBytes, from.totalBytes * resolved.reclaimMinimumRatio);
    intervals.push({
      from: from.checkedAt,
      to: to.checkedAt,
      fromIndex: index - 1,
      toIndex: index,
      durationHours,
      deltaBytes,
      kind: deltaBytes <= -reclaimThreshold ? "reclaim" : deltaBytes > 0 ? "growth" : "stable"
    });
  }

  const reclaimIntervals = intervals.filter((interval) => interval.kind === "reclaim");
  const lastReclaim = reclaimIntervals.at(-1);
  const epochStartIndex = lastReclaim?.toIndex ?? 0;
  const epochSamples = samples.slice(epochStartIndex);
  const minimumIntervalHours = resolved.minimumIntervalMinutes / 60;
  const epochIntervals = intervals.filter(
    (interval) => interval.fromIndex >= epochStartIndex && interval.durationHours >= minimumIntervalHours
  );
  const epochSpanHours = epochSamples.length > 1
    ? (epochSamples.at(-1).checkedAtMs - epochSamples[0].checkedAtMs) / HOUR_MS
    : 0;
  const evidenceReady = epochSamples.length >= resolved.minimumSamples && epochSpanHours >= resolved.minimumSpanHours;
  const netGrowthBytes = epochSamples.length > 1
    ? epochSamples.at(-1).totalBytes - epochSamples[0].totalBytes
    : 0;
  const growthBytesPerDay = evidenceReady && epochSpanHours > 0
    ? Math.max(0, netGrowthBytes) / epochSpanHours * DAY_HOURS
    : 0;
  const grossGrowthBytes = epochIntervals.reduce(
    (sum, interval) => sum + Math.max(0, interval.deltaBytes),
    0
  );
  const observedIntervalHours = epochIntervals.reduce((sum, interval) => sum + interval.durationHours, 0);
  const grossGrowthBytesPerDay = evidenceReady && observedIntervalHours > 0
    ? grossGrowthBytes / observedIntervalHours * DAY_HOURS
    : 0;
  const latest = samples.at(-1);
  const latestAge = normalizeEvidenceAge(latest.checkedAtMs, nowMs, resolved);
  const latestAgeHours = latestAge.valid ? latestAge.ageMs / HOUR_MS : 0;
  const tableAttribution = tableGrowthAttribution(epochSamples, resolved.contributorLimit);
  const latestStatsReset = latest.statsReset;
  const tempEpoch = monotonicCounterEpoch(samples, "tempBytes", ["tempBytes", "tempFiles"], "statsReset");
  const tempStatsAvailable = Number.isFinite(latest.tempBytes);
  const tempEpochSamples = tempStatsAvailable ? tempEpoch.samples : [];
  const tempEpochSpanHours = tempEpochSamples.length > 1
    ? (tempEpochSamples.at(-1).checkedAtMs - tempEpochSamples[0].checkedAtMs) / HOUR_MS
    : 0;
  const tempSpillBytes = tempEpochSamples.length > 1
    ? Math.max(0, tempEpochSamples.at(-1).tempBytes - tempEpochSamples[0].tempBytes)
    : 0;
  const tempEvidenceReady = tempEpochSamples.length >= 2 && tempEpochSpanHours >= resolved.minimumTempSpanHours;
  const tempBytesPerDay = tempEvidenceReady && tempEpochSpanHours > 0
    ? tempSpillBytes / tempEpochSpanHours * DAY_HOURS
    : 0;
  const tempRateStatus = tempBytesPerDay >= resolved.criticalTempBytesPerDay
    ? "critical"
    : tempBytesPerDay >= resolved.warningTempBytesPerDay
      ? "attention"
      : "ok";
  const ioEpoch = monotonicCounterEpoch(samples, "ioReads", [
    "ioReads", "ioReadBytes", "ioReadTimeMs",
    "ioWrites", "ioWriteBytes", "ioWriteTimeMs",
    "ioFsyncs", "ioFsyncTimeMs"
  ], "ioStatsReset");
  const ioStatsAvailable = Number.isFinite(latest.ioReads);
  const ioEpochSamples = ioStatsAvailable ? ioEpoch.samples : [];
  const ioEpochSpanHours = ioEpochSamples.length > 1
    ? (ioEpochSamples.at(-1).checkedAtMs - ioEpochSamples[0].checkedAtMs) / HOUR_MS
    : 0;
  const ioEvidenceReady = ioEpochSamples.length >= 2 && ioEpochSpanHours >= resolved.minimumIoSpanHours;
  const ioReadOperations = counterDelta(ioEpochSamples, "ioReads");
  const ioReadBytes = counterDelta(ioEpochSamples, "ioReadBytes");
  const ioReadTimeMs = counterDelta(ioEpochSamples, "ioReadTimeMs");
  const ioWriteOperations = counterDelta(ioEpochSamples, "ioWrites");
  const ioWriteBytes = counterDelta(ioEpochSamples, "ioWriteBytes");
  const ioWriteTimeMs = counterDelta(ioEpochSamples, "ioWriteTimeMs");
  const ioFsyncOperations = counterDelta(ioEpochSamples, "ioFsyncs");
  const ioFsyncTimeMs = counterDelta(ioEpochSamples, "ioFsyncTimeMs");
  const ioIntervalSeconds = ioEpochSpanHours * 3600;
  const ioAverageReadMs = ioReadOperations >= resolved.minimumIoOperations ? ioReadTimeMs / ioReadOperations : 0;
  const ioAverageWriteMs = ioWriteOperations >= resolved.minimumIoOperations ? ioWriteTimeMs / ioWriteOperations : 0;
  const ioAverageFsyncMs = ioFsyncOperations >= resolved.minimumIoOperations ? ioFsyncTimeMs / ioFsyncOperations : 0;
  const ioOperationEvidence = [ioReadOperations, ioWriteOperations, ioFsyncOperations]
    .some((operations) => operations >= resolved.minimumIoOperations);
  const ioWorstAverageMs = Math.max(ioAverageReadMs, ioAverageWriteMs, ioAverageFsyncMs);
  const ioRateStatus = ioWorstAverageMs >= resolved.criticalIntervalIoMs
    ? "critical"
    : ioWorstAverageMs >= resolved.warningIntervalIoMs
      ? "attention"
      : "ok";
  const skippedTrend = { status: "skipped", available: false, samples: 0 };
  const hostDiskTrend = includeDiskEvidence
    ? analyzeDiskAvailability(samples, {
        source: "hostDiskSource",
        total: "hostDiskTotalBytes",
        available: "hostDiskAvailableBytes"
      }, resolved)
    : skippedTrend;
  const hostBackingDiskTrend = includeDiskEvidence
    ? analyzeDiskAvailability(samples, {
        source: "hostBackingDiskSource",
        total: "hostBackingDiskTotalBytes",
        available: "hostBackingDiskAvailableBytes"
      }, resolved)
    : skippedTrend;
  const dockerExternalDanglingTrend = includeDockerEvidence
    ? analyzeDockerByteTrend(samples, "dockerExternalDanglingVolumeBytes", resolved)
    : skippedTrend;
  const dockerReclaimableVolumeTrend = includeDockerEvidence
    ? analyzeDockerByteTrend(samples, "dockerReclaimableVolumeBytes", resolved)
    : skippedTrend;
  const latestDockerExternalDanglingBytes = includeDockerEvidence ? latest.dockerExternalDanglingVolumeBytes : undefined;
  const latestDockerFoundryDanglingBytes = includeDockerEvidence ? latest.dockerFoundryDanglingVolumeBytes : undefined;
  const dockerPressureStatus = !includeDockerEvidence
    ? "skipped"
    : ["ok", "attention", "critical"].includes(latest.dockerStorageStatus)
    ? latest.dockerStorageStatus
    : (
        latestDockerExternalDanglingBytes >= resolved.criticalDockerExternalDanglingBytes
        || latestDockerFoundryDanglingBytes >= resolved.criticalDockerFoundryDanglingBytes
      )
      ? "critical"
      : (
          latestDockerExternalDanglingBytes >= resolved.warningDockerExternalDanglingBytes
          || latestDockerFoundryDanglingBytes >= resolved.warningDockerFoundryDanglingBytes
        )
        ? "attention"
        : Number.isFinite(latestDockerExternalDanglingBytes) || Number.isFinite(latestDockerFoundryDanglingBytes)
          ? "ok"
          : "unavailable";

  if (!latestAge.clockSkewCompliant && futureSamples.length === 0) {
    findings.push({ severity: "critical", code: "storage_trend_clock_skew_detected", message: "latest storage snapshot timestamp is too far in the future" });
  } else if (latestAgeHours > resolved.maxSampleAgeHours) {
    findings.push({ severity: "attention", code: "storage_trend_sample_stale", message: "latest storage snapshot is older than the configured evidence window" });
  }
  if (!evidenceReady) {
    findings.push({ severity: "info", code: "storage_trend_evidence_insufficient", message: "post-reclaim sample count or time span is not yet sufficient for a growth gate" });
  } else if (growthBytesPerDay >= resolved.criticalGrowthBytesPerDay) {
    findings.push({ severity: "critical", code: "storage_growth_rate_critical", message: "post-reclaim net storage growth crossed the critical daily threshold" });
  } else if (growthBytesPerDay >= resolved.warningGrowthBytesPerDay) {
    findings.push({ severity: "attention", code: "storage_growth_rate_attention", message: "post-reclaim net storage growth crossed the warning daily threshold" });
  }
  if (lastReclaim) {
    findings.push({ severity: "info", code: "storage_physical_reclaim_observed", message: "a physical reclaim drop reset the active growth epoch" });
  }
  if (incompatibleSamples > 0) {
    findings.push({ severity: "info", code: "storage_metric_transition_observed", message: "older snapshots used an incompatible storage metric and were excluded from the active trend" });
  }
  if (tempStatsAvailable && !tempEvidenceReady) {
    findings.push({ severity: "info", code: "temp_spill_evidence_insufficient", message: "temporary-file statistics do not yet span the configured rate window" });
  } else if (tempBytesPerDay >= resolved.criticalTempBytesPerDay) {
    findings.push({ severity: "critical", code: "temp_spill_rate_critical", message: "temporary-file writes crossed the critical daily threshold" });
  } else if (tempBytesPerDay >= resolved.warningTempBytesPerDay) {
    findings.push({ severity: "attention", code: "temp_spill_rate_attention", message: "temporary-file writes crossed the warning daily threshold" });
  }
  if (tempStatsAvailable && tempEpoch.resetObserved) {
    findings.push({ severity: "info", code: "temp_spill_stats_reset_observed", message: "temporary-file rate uses only samples after the latest PostgreSQL statistics reset" });
  }
  if (ioStatsAvailable && !ioEvidenceReady) {
    findings.push({ severity: "info", code: "io_interval_evidence_insufficient", message: "pg_stat_io counters do not yet span the configured interval window" });
  } else if (ioEvidenceReady && !ioOperationEvidence) {
    findings.push({ severity: "info", code: "io_interval_activity_insufficient", message: "pg_stat_io interval activity is below the latency sample threshold" });
  } else if (ioRateStatus === "critical") {
    findings.push({ severity: "critical", code: "io_interval_latency_critical", message: "interval read, write, or fsync latency crossed the critical threshold" });
  } else if (ioRateStatus === "attention") {
    findings.push({ severity: "attention", code: "io_interval_latency_attention", message: "interval read, write, or fsync latency crossed the warning threshold" });
  }
  if (ioStatsAvailable && ioEpoch.resetObserved) {
    findings.push({ severity: "info", code: "io_stats_reset_observed", message: "I/O rates use only samples after the latest PostgreSQL statistics reset" });
  }
  if (includeDockerEvidence && dockerPressureStatus === "critical") {
    findings.push({ severity: "critical", code: "docker_dangling_volume_pressure_critical", message: "current Docker dangling volume bytes crossed a critical capacity threshold" });
  } else if (dockerPressureStatus === "attention") {
    findings.push({ severity: "attention", code: "docker_dangling_volume_pressure_attention", message: "current Docker dangling volume bytes require capacity review" });
  }
  for (const [scope, dockerTrend] of (includeDockerEvidence ? [
    ["external_dangling", dockerExternalDanglingTrend],
    ["reclaimable", dockerReclaimableVolumeTrend]
  ] : [])) {
    if (!dockerTrend.available) continue;
    if (dockerTrend.status === "insufficient") {
      findings.push({ severity: "info", code: "docker_volume_growth_evidence_insufficient", scope, message: "Docker volume samples do not yet span the configured growth window" });
    } else if (dockerTrend.status === "critical") {
      findings.push({ severity: "critical", code: "docker_volume_growth_rate_critical", scope, message: "Docker volume growth crossed the critical daily threshold" });
    } else if (dockerTrend.status === "attention") {
      findings.push({ severity: "attention", code: "docker_volume_growth_rate_attention", scope, message: "Docker volume growth crossed the warning daily threshold" });
    }
    if (dockerTrend.reclaimEvents > 0) {
      findings.push({ severity: "info", code: "docker_volume_reclaim_observed", scope, message: "a Docker volume reclaim reset the active growth epoch" });
    }
  }
  if (includeDockerEvidence && dockerExternalDanglingTrend.status === "ok"
    && dockerExternalDanglingTrend.movement === "static"
    && latestDockerExternalDanglingBytes >= resolved.warningDockerExternalDanglingBytes) {
    findings.push({ severity: "info", code: "docker_external_dangling_static_residue", message: "external dangling volume pressure is static across the configured evidence window" });
  }
  for (const [scope, diskTrend] of (includeDiskEvidence
    ? [["container", hostDiskTrend], ["backing", hostBackingDiskTrend]]
    : [])) {
    if (!diskTrend.available) continue;
    if (diskTrend.status === "insufficient") {
      findings.push({ severity: "info", code: "disk_consumption_evidence_insufficient", scope, message: "disk availability samples do not yet span the configured forecast window" });
    } else if (diskTrend.status === "critical") {
      findings.push({ severity: "critical", code: "host_disk_exhaustion_forecast_critical", scope, message: "disk consumption trend is projected to cross the critical capacity target within the configured horizon" });
    } else if (diskTrend.status === "attention") {
      findings.push({ severity: "attention", code: "host_disk_exhaustion_forecast_attention", scope, message: "disk consumption trend is projected to cross the warning capacity target within the configured horizon" });
    }
    if (diskTrend.capacityEpochResetObserved) {
      findings.push({ severity: "info", code: "host_disk_capacity_epoch_reset", scope, message: "disk forecast uses only samples after the latest filesystem source or capacity change" });
    }
  }

  const status = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.some((finding) => finding.severity === "attention")
      ? "attention"
      : "ok";
  return {
    status,
    summary: {
      status,
      trendStatus: evidenceReady ? status : "insufficient",
      metric,
      samples: samples.length,
      incompatibleSamples,
      epochSamples: epochSamples.length,
      intervalSamples: epochIntervals.length,
      reclaimEvents: reclaimIntervals.length,
      latestCheckedAt: latest.checkedAt,
      latestAgeHours,
      futureSamplesExcluded: futureSamples.length,
      latestFutureSampleCheckedAt: latestFutureSample?.checkedAt,
      latestFutureSkewMs: Math.max(maximumFutureSkewMs, latestAge.futureSkewMs ?? 0),
      clockSkewToleranceMs: latestAge.clockSkewToleranceMs,
      clockSkewCompliant: futureSamples.length === 0 && latestAge.clockSkewCompliant,
      latestTotalBytes: latest.totalBytes,
      epochStartCheckedAt: epochSamples[0]?.checkedAt,
      epochStartTotalBytes: epochSamples[0]?.totalBytes ?? latest.totalBytes,
      epochSpanHours,
      netGrowthBytes,
      growthBytesPerDay: rounded(growthBytesPerDay),
      grossGrowthBytes,
      grossGrowthBytesPerDay: rounded(grossGrowthBytesPerDay),
      warningGrowthBytesPerDay: resolved.warningGrowthBytesPerDay,
      criticalGrowthBytesPerDay: resolved.criticalGrowthBytesPerDay,
      tempTrendStatus: !tempStatsAvailable ? "unavailable" : tempEvidenceReady ? tempRateStatus : "insufficient",
      tempStatsReset: latestStatsReset,
      tempStatsResetAvailable: typeof latestStatsReset === "string",
      latestTempFiles: latest.tempFiles,
      latestTempBytes: latest.tempBytes,
      tempEpochSamples: tempEpochSamples.length,
      tempEpochSpanHours,
      tempSpillBytes,
      tempBytesPerDay: rounded(tempBytesPerDay),
      warningTempBytesPerDay: resolved.warningTempBytesPerDay,
      criticalTempBytesPerDay: resolved.criticalTempBytesPerDay,
      ioTrendStatus: !ioStatsAvailable
        ? "unavailable"
        : !ioEvidenceReady
          ? "insufficient"
          : !ioOperationEvidence
            ? "low_activity"
            : ioRateStatus,
      ioStatsReset: latest.ioStatsReset,
      ioStatsResetAvailable: typeof latest.ioStatsReset === "string",
      ioEpochSamples: ioEpochSamples.length,
      ioEpochSpanHours,
      ioReadOperations,
      ioReadIops: ioIntervalSeconds > 0 ? roundedRate(ioReadOperations / ioIntervalSeconds) : 0,
      ioReadBytesPerSecond: ioIntervalSeconds > 0 ? rounded(ioReadBytes / ioIntervalSeconds) : 0,
      ioIntervalAverageReadMs: roundedRate(ioAverageReadMs),
      ioWriteOperations,
      ioWriteIops: ioIntervalSeconds > 0 ? roundedRate(ioWriteOperations / ioIntervalSeconds) : 0,
      ioWriteBytesPerSecond: ioIntervalSeconds > 0 ? rounded(ioWriteBytes / ioIntervalSeconds) : 0,
      ioIntervalAverageWriteMs: roundedRate(ioAverageWriteMs),
      ioFsyncOperations,
      ioFsyncsPerSecond: ioIntervalSeconds > 0 ? roundedRate(ioFsyncOperations / ioIntervalSeconds) : 0,
      ioIntervalAverageFsyncMs: roundedRate(ioAverageFsyncMs),
      warningIntervalIoMs: resolved.warningIntervalIoMs,
      criticalIntervalIoMs: resolved.criticalIntervalIoMs,
      dockerEvidenceIncluded: includeDockerEvidence,
      diskEvidenceIncluded: includeDiskEvidence,
      dockerPressureStatus,
      latestDockerVolumeBytes: latest.dockerVolumeBytes,
      latestDockerReclaimableVolumeBytes: latest.dockerReclaimableVolumeBytes,
      latestDockerExternalDanglingVolumeBytes: latestDockerExternalDanglingBytes,
      latestDockerFoundryDanglingVolumeBytes: latestDockerFoundryDanglingBytes,
      warningDockerExternalDanglingBytes: resolved.warningDockerExternalDanglingBytes,
      criticalDockerExternalDanglingBytes: resolved.criticalDockerExternalDanglingBytes,
      warningDockerFoundryDanglingBytes: resolved.warningDockerFoundryDanglingBytes,
      criticalDockerFoundryDanglingBytes: resolved.criticalDockerFoundryDanglingBytes,
      dockerExternalDanglingTrend,
      dockerReclaimableVolumeTrend,
      hostDiskTrend,
      hostBackingDiskTrend,
      ...tableAttribution,
      findings
    },
    samples: samples.map(({ tables: _tables, ...sample }) => sample),
    intervals
  };
}

export async function checkStorageTrend(options = {}) {
  const resolved = { ...defaultStorageTrendOptions, ...options };
  const evidence = await readStorageTrendSamples(resolved);
  const report = analyzeStorageTrend(evidence.samples, resolved);
  return {
    checkedAt: options.now ?? new Date().toISOString(),
    snapshotDirs: resolved.snapshotDirs.map((dir) => resolve(dir)),
    scannedReports: evidence.scannedReports,
    skippedReports: evidence.skipped,
    ...report
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseStorageTrendArgs(args);
  const report = await checkStorageTrend(options);
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
