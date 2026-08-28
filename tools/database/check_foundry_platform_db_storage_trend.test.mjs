import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  analyzeStorageTrend,
  defaultStorageTrendOptions,
  parseStorageTrendArgs,
  readStorageTrendSamples,
  storageTrendSampleFromScaleSnapshot
} from "./check_foundry_platform_db_storage_trend.mjs";

function sample(checkedAt, totalBytes, tables = []) {
  return {
    checkedAt,
    checkedAtMs: Date.parse(checkedAt),
    status: "ok",
    rowEstimate: 10,
    tableBytes: Math.floor(totalBytes * 0.6),
    indexBytes: Math.ceil(totalBytes * 0.4),
    totalBytes,
    tables
  };
}

function snapshot(checkedAt, totalBytes, databaseBytes = undefined) {
  return {
    checkedAt,
    results: [{
      id: "storage",
      status: "ok",
      summary: {
        status: "ok",
        rowEstimate: 10,
        tableBytes: Math.floor(totalBytes * 0.6),
        indexBytes: Math.ceil(totalBytes * 0.4),
        totalBytes,
        ...(databaseBytes === undefined ? {} : {
          storageMetric: "database_physical_bytes_v1",
          databaseBytes,
          userRelationBytes: Math.floor(databaseBytes * 0.8),
          databaseOverheadBytes: Math.ceil(databaseBytes * 0.2),
          hostDiskSource: "docker",
          hostDiskTotalBytes: 10_000,
          hostDiskAvailableBytes: 4000,
          hostBackingDiskSource: "docker-backing-volume",
          hostBackingDiskTotalBytes: 20_000,
          hostBackingDiskAvailableBytes: 5000,
          dockerStorageStatus: "attention",
          dockerVolumeBytes: 4000,
          dockerReclaimableVolumeBytes: 3000,
          dockerExternalDanglingVolumeBytes: 2000,
          dockerFoundryDanglingVolumeBytes: 1000,
          ioStatsReset: "2026-08-01T00:00:00.000Z",
          ioReads: 100,
          ioReadBytes: 1000,
          ioReadTimeMs: 10,
          ioWrites: 50,
          ioWriteBytes: 500,
          ioWriteTimeMs: 10,
          ioFsyncs: 10,
          ioFsyncTimeMs: 10
        }),
        tableStorage: [
          { table: "table-a", area: "test", rowEstimate: 5, tableBytes: totalBytes, indexBytes: 0, totalBytes }
        ]
      }
    }]
  };
}

test("storage trend arguments stay bounded and accept repeated snapshot directories", () => {
  const defaults = parseStorageTrendArgs([]);
  assert.deepEqual(defaults.snapshotDirs, defaultStorageTrendOptions.snapshotDirs);
  assert.equal(defaults.strict, false);

  const options = parseStorageTrendArgs([
    "--strict",
    "--snapshot-dir", "artifacts/a",
    "--snapshot-dir", "artifacts/b",
    "--limit", "5000",
    "--minimum-samples", "0",
    "--contributor-limit", "5",
    "--minimum-span-hours", "24",
    "--minimum-temp-span-hours", "2",
    "--warning-temp-bytes-per-day", "1000",
    "--minimum-io-span-hours", "3",
    "--minimum-io-operations", "500",
    "--warning-interval-io-ms", "15",
    "--minimum-disk-samples", "4",
    "--minimum-disk-span-hours", "12",
    "--warning-disk-forecast-days", "21",
    "--minimum-docker-samples", "4",
    "--minimum-docker-span-hours", "2",
    "--warning-docker-growth-bytes-per-day", "6000"
  ]);
  assert.equal(options.strict, true);
  assert.deepEqual(options.snapshotDirs, ["artifacts/a", "artifacts/b"]);
  assert.equal(options.sampleLimit, 1000);
  assert.equal(options.minimumSamples, 2);
  assert.equal(options.contributorLimit, 5);
  assert.equal(options.minimumSpanHours, 24);
  assert.equal(options.minimumTempSpanHours, 2);
  assert.equal(options.warningTempBytesPerDay, 1000);
  assert.equal(options.minimumIoSpanHours, 3);
  assert.equal(options.minimumIoOperations, 500);
  assert.equal(options.warningIntervalIoMs, 15);
  assert.equal(options.minimumDiskSamples, 4);
  assert.equal(options.minimumDiskSpanHours, 12);
  assert.equal(options.warningDiskForecastDays, 21);
  assert.equal(options.minimumDockerSamples, 4);
  assert.equal(options.minimumDockerSpanHours, 2);
  assert.equal(options.warningDockerGrowthBytesPerDay, 6000);
});

test("storage trend sample extracts only the bounded storage summary", () => {
  const normalized = storageTrendSampleFromScaleSnapshot(
    snapshot("2026-08-01T00:00:00.000Z", 1000),
    "snapshot.json"
  );
  assert.equal(normalized.totalBytes, 1000);
  assert.equal(normalized.metric, "watched_relation_bytes_v1");
  assert.equal(normalized.tableBytes, 600);
  assert.equal(normalized.indexBytes, 400);
  assert.equal(normalized.sourcePath, "snapshot.json");
  assert.equal(normalized.tables[0].table, "table-a");
  assert.equal(storageTrendSampleFromScaleSnapshot({ checkedAt: "invalid" }), undefined);

  const physical = storageTrendSampleFromScaleSnapshot(
    snapshot("2026-08-01T00:00:00.000Z", 1000, 1600)
  );
  assert.equal(physical.totalBytes, 1600);
  assert.equal(physical.metric, "database_physical_bytes_v1");
  assert.equal(physical.userRelationBytes, 1280);
  assert.equal(physical.hostDiskSource, "docker");
  assert.equal(physical.hostDiskAvailableBytes, 4000);
  assert.equal(physical.hostBackingDiskAvailableBytes, 5000);
  assert.equal(physical.dockerStorageStatus, "attention");
  assert.equal(physical.dockerReclaimableVolumeBytes, 3000);
  assert.equal(physical.dockerExternalDanglingVolumeBytes, 2000);
  assert.equal(physical.ioReadTimeMs, 10);
});

test("storage trend preserves the Docker diagnostic pressure verdict", () => {
  const metric = "database_physical_bytes_v1";
  const report = analyzeStorageTrend([{
    ...sample("2026-08-01T00:00:00.000Z", 1000),
    metric,
    dockerStorageStatus: "critical",
    dockerExternalDanglingVolumeBytes: 1,
    dockerFoundryDanglingVolumeBytes: 0
  }], {
    now: "2026-08-01T00:00:00.000Z",
    warningDockerExternalDanglingBytes: 1000,
    criticalDockerExternalDanglingBytes: 2000
  });

  assert.equal(report.status, "critical");
  assert.equal(report.summary.dockerPressureStatus, "critical");
  assert.ok(report.summary.findings.some((finding) => finding.code === "docker_dangling_volume_pressure_critical"));
});

test("storage trend explicitly excludes Docker and disk history for a non-Docker snapshot", () => {
  const metric = "database_physical_bytes_v1";
  const report = analyzeStorageTrend([{
    ...sample("2026-08-01T00:00:00.000Z", 1000),
    metric,
    dockerStorageStatus: "critical",
    dockerExternalDanglingVolumeBytes: 1000,
    dockerFoundryDanglingVolumeBytes: 1000,
    hostDiskSource: "docker",
    hostDiskTotalBytes: 1000,
    hostDiskAvailableBytes: 1
  }], {
    now: "2026-08-01T00:00:00.000Z",
    includeDockerEvidence: false,
    includeDiskEvidence: false
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.dockerEvidenceIncluded, false);
  assert.equal(report.summary.diskEvidenceIncluded, false);
  assert.equal(report.summary.dockerPressureStatus, "skipped");
  assert.equal(report.summary.dockerExternalDanglingTrend.status, "skipped");
  assert.equal(report.summary.hostDiskTrend.status, "skipped");
  assert.equal(report.summary.findings.some((finding) => finding.code.startsWith("docker_")), false);
  assert.equal(report.summary.findings.some((finding) => finding.code.startsWith("host_disk_")), false);
});

test("storage trend distinguishes static Docker residue from ongoing growth", () => {
  const gib = 1024 ** 3;
  const metric = "database_physical_bytes_v1";
  const docker = {
    dockerVolumeBytes: 250 * gib,
    dockerReclaimableVolumeBytes: 220 * gib,
    dockerExternalDanglingVolumeBytes: 200 * gib,
    dockerFoundryDanglingVolumeBytes: 0
  };
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, ...docker },
    { ...sample("2026-08-01T01:00:00.000Z", 1000), metric, ...docker },
    { ...sample("2026-08-01T02:00:00.000Z", 1000), metric, ...docker }
  ], {
    now: "2026-08-01T02:00:00.000Z",
    minimumDockerSamples: 3,
    minimumDockerSpanHours: 1
  });

  assert.equal(report.status, "attention");
  assert.equal(report.summary.dockerPressureStatus, "attention");
  assert.equal(report.summary.dockerExternalDanglingTrend.status, "ok");
  assert.equal(report.summary.dockerExternalDanglingTrend.movement, "static");
  assert.equal(report.summary.dockerExternalDanglingTrend.growthBytesPerDay, 0);
  assert.ok(report.summary.findings.some((finding) => finding.code === "docker_external_dangling_static_residue"));
});

test("storage trend gates sustained Docker volume growth without whole-history extrapolation", () => {
  const gib = 1024 ** 3;
  const metric = "database_physical_bytes_v1";
  const dockerSample = (checkedAt, external, reclaimable) => ({
    ...sample(checkedAt, 1000),
    metric,
    dockerVolumeBytes: 300 * gib,
    dockerExternalDanglingVolumeBytes: external * gib,
    dockerReclaimableVolumeBytes: reclaimable * gib,
    dockerFoundryDanglingVolumeBytes: 0
  });
  const report = analyzeStorageTrend([
    dockerSample("2026-08-01T00:00:00.000Z", 10, 20),
    dockerSample("2026-08-01T01:00:00.000Z", 20, 30),
    dockerSample("2026-08-01T02:00:00.000Z", 30, 40)
  ], {
    now: "2026-08-01T02:00:00.000Z",
    minimumDockerSamples: 3,
    minimumDockerSpanHours: 1,
    warningDockerGrowthBytesPerDay: 100 * gib,
    criticalDockerGrowthBytesPerDay: 500 * gib,
    warningDockerExternalDanglingBytes: 1000 * gib,
    warningDockerFoundryDanglingBytes: 1000 * gib
  });

  assert.equal(report.status, "attention");
  assert.equal(report.summary.dockerPressureStatus, "ok");
  assert.equal(report.summary.dockerExternalDanglingTrend.status, "attention");
  assert.equal(report.summary.dockerExternalDanglingTrend.movement, "growing");
  assert.equal(report.summary.dockerExternalDanglingTrend.growthBytesPerDay, 240 * gib);
  assert.ok(report.summary.findings.some((finding) => finding.code === "docker_volume_growth_rate_attention"));
});

test("storage trend starts a new Docker epoch after reclaim", () => {
  const gib = 1024 ** 3;
  const metric = "database_physical_bytes_v1";
  const dockerSample = (checkedAt, bytes) => ({
    ...sample(checkedAt, 1000),
    metric,
    dockerExternalDanglingVolumeBytes: bytes,
    dockerReclaimableVolumeBytes: bytes,
    dockerFoundryDanglingVolumeBytes: 0
  });
  const report = analyzeStorageTrend([
    dockerSample("2026-08-01T00:00:00.000Z", 400 * gib),
    dockerSample("2026-08-01T01:00:00.000Z", 100 * gib),
    dockerSample("2026-08-01T02:00:00.000Z", 100 * gib)
  ], {
    now: "2026-08-01T02:00:00.000Z",
    minimumDockerSamples: 2,
    minimumDockerSpanHours: 1,
    warningDockerExternalDanglingBytes: 1000 * gib,
    warningDockerFoundryDanglingBytes: 1000 * gib
  });

  assert.equal(report.summary.dockerExternalDanglingTrend.status, "ok");
  assert.equal(report.summary.dockerExternalDanglingTrend.movement, "static");
  assert.equal(report.summary.dockerExternalDanglingTrend.samples, 2);
  assert.equal(report.summary.dockerExternalDanglingTrend.reclaimEvents, 1);
  assert.equal(report.summary.dockerExternalDanglingTrend.growthBytesPerDay, 0);
  assert.ok(report.summary.findings.some((finding) => finding.code === "docker_volume_reclaim_observed"));
});

test("storage trend starts a compatible epoch when the physical metric replaces watched totals", () => {
  const report = analyzeStorageTrend([
    sample("2026-08-01T00:00:00.000Z", 100),
    sample("2026-08-01T12:00:00.000Z", 110),
    { ...sample("2026-08-02T00:00:00.000Z", 1000), metric: "database_physical_bytes_v1" },
    { ...sample("2026-08-02T12:00:00.000Z", 1010), metric: "database_physical_bytes_v1" }
  ], {
    now: "2026-08-02T12:00:00.000Z",
    minimumSamples: 3,
    minimumSpanHours: 6
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.metric, "database_physical_bytes_v1");
  assert.equal(report.summary.samples, 2);
  assert.equal(report.summary.incompatibleSamples, 2);
  assert.equal(report.summary.reclaimEvents, 0);
  assert.equal(report.summary.trendStatus, "insufficient");
  assert.ok(report.summary.findings.some((finding) => finding.code === "storage_metric_transition_observed"));
});

test("storage trend gates temporary-file write rate within one statistics epoch", () => {
  const metric = "database_physical_bytes_v1";
  const statsReset = "2026-08-01T00:00:00.000Z";
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, statsReset, tempFiles: 1, tempBytes: 100 },
    { ...sample("2026-08-01T02:00:00.000Z", 1000), metric, statsReset, tempFiles: 5, tempBytes: 2 * 1024 * 1024 * 1024 + 100 }
  ], {
    now: "2026-08-01T02:00:00.000Z",
    minimumSamples: 3,
    minimumSpanHours: 6,
    minimumTempSpanHours: 1,
    warningTempBytesPerDay: 10 * 1024 * 1024 * 1024,
    criticalTempBytesPerDay: 50 * 1024 * 1024 * 1024
  });

  assert.equal(report.status, "attention");
  assert.equal(report.summary.tempTrendStatus, "attention");
  assert.equal(report.summary.tempSpillBytes, 2 * 1024 * 1024 * 1024);
  assert.equal(report.summary.tempBytesPerDay, 24 * 1024 * 1024 * 1024);
  assert.ok(report.summary.findings.some((finding) => finding.code === "temp_spill_rate_attention"));
});

test("storage trend never compares temporary-file counters across a statistics reset", () => {
  const metric = "database_physical_bytes_v1";
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, statsReset: "2026-07-01T00:00:00.000Z", tempBytes: 100_000 },
    { ...sample("2026-08-01T12:00:00.000Z", 1000), metric, statsReset: "2026-08-01T06:00:00.000Z", tempBytes: 10 }
  ], {
    now: "2026-08-01T12:00:00.000Z",
    minimumTempSpanHours: 1,
    warningTempBytesPerDay: 1,
    criticalTempBytesPerDay: 2
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.tempTrendStatus, "insufficient");
  assert.equal(report.summary.tempEpochSamples, 1);
  assert.equal(report.summary.tempSpillBytes, 0);
  assert.ok(report.summary.findings.some((finding) => finding.code === "temp_spill_stats_reset_observed"));
  assert.equal(report.summary.findings.some((finding) => finding.code === "temp_spill_rate_critical"), false);
});

test("storage trend uses monotonic temporary counters when stats_reset is null", () => {
  const metric = "database_physical_bytes_v1";
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, tempFiles: 2, tempBytes: 100 },
    { ...sample("2026-08-01T02:00:00.000Z", 1000), metric, tempFiles: 3, tempBytes: 200 }
  ], {
    now: "2026-08-01T02:00:00.000Z",
    minimumTempSpanHours: 1,
    warningTempBytesPerDay: 10_000,
    criticalTempBytesPerDay: 20_000
  });

  assert.equal(report.summary.tempTrendStatus, "ok");
  assert.equal(report.summary.tempStatsResetAvailable, false);
  assert.equal(report.summary.tempEpochSamples, 2);
  assert.equal(report.summary.tempSpillBytes, 100);
  assert.equal(report.summary.tempBytesPerDay, 1200);
});

test("storage trend gates interval I/O latency from counter deltas", () => {
  const metric = "database_physical_bytes_v1";
  const reset = "2026-08-01T00:00:00.000Z";
  const report = analyzeStorageTrend([
    {
      ...sample("2026-08-01T00:00:00.000Z", 1000), metric, ioStatsReset: reset,
      ioReads: 1000, ioReadBytes: 100_000, ioReadTimeMs: 1000,
      ioWrites: 1000, ioWriteBytes: 100_000, ioWriteTimeMs: 1000,
      ioFsyncs: 1000, ioFsyncTimeMs: 1000
    },
    {
      ...sample("2026-08-01T02:00:00.000Z", 1000), metric, ioStatsReset: reset,
      ioReads: 3000, ioReadBytes: 300_000, ioReadTimeMs: 61_000,
      ioWrites: 3000, ioWriteBytes: 300_000, ioWriteTimeMs: 3000,
      ioFsyncs: 3000, ioFsyncTimeMs: 5000
    }
  ], {
    now: "2026-08-01T02:00:00.000Z",
    minimumIoSpanHours: 1,
    minimumIoOperations: 1000,
    warningIntervalIoMs: 20,
    criticalIntervalIoMs: 50
  });

  assert.equal(report.status, "attention");
  assert.equal(report.summary.ioTrendStatus, "attention");
  assert.equal(report.summary.ioReadOperations, 2000);
  assert.equal(report.summary.ioIntervalAverageReadMs, 30);
  assert.equal(report.summary.ioIntervalAverageWriteMs, 1);
  assert.equal(report.summary.ioIntervalAverageFsyncMs, 2);
  assert.ok(report.summary.findings.some((finding) => finding.code === "io_interval_latency_attention"));
});

test("storage trend never compares I/O counters across pg_stat_io reset", () => {
  const metric = "database_physical_bytes_v1";
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, ioStatsReset: "old", ioReads: 100_000, ioReadTimeMs: 1_000_000 },
    { ...sample("2026-08-01T02:00:00.000Z", 1000), metric, ioStatsReset: "new", ioReads: 10, ioReadTimeMs: 10 }
  ], {
    now: "2026-08-01T02:00:00.000Z",
    minimumIoSpanHours: 0,
    minimumIoOperations: 1,
    warningIntervalIoMs: 1,
    criticalIntervalIoMs: 2
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.ioTrendStatus, "insufficient");
  assert.equal(report.summary.ioEpochSamples, 1);
  assert.equal(report.summary.ioReadOperations, 0);
  assert.ok(report.summary.findings.some((finding) => finding.code === "io_stats_reset_observed"));
  assert.equal(report.summary.findings.some((finding) => finding.code === "io_interval_latency_critical"), false);
});

test("storage trend forecasts disk warning and critical capacity horizons", () => {
  const gib = 1024 ** 3;
  const metric = "database_physical_bytes_v1";
  const total = 1024 * gib;
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: total, hostDiskAvailableBytes: 280 * gib },
    { ...sample("2026-08-01T12:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: total, hostDiskAvailableBytes: 240 * gib },
    { ...sample("2026-08-02T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: total, hostDiskAvailableBytes: 200 * gib }
  ], {
    now: "2026-08-02T00:00:00.000Z",
    minimumDiskSamples: 3,
    minimumDiskSpanHours: 6,
    warningDiskForecastDays: 14,
    criticalDiskForecastDays: 3
  });

  assert.equal(report.status, "critical");
  assert.equal(report.summary.hostDiskTrend.status, "critical");
  assert.equal(report.summary.hostDiskTrend.consumptionBytesPerDay, 80 * gib);
  assert.ok(report.summary.hostDiskTrend.daysToCritical < 2);
  assert.ok(report.summary.findings.some((finding) => finding.code === "host_disk_exhaustion_forecast_critical"));
});

test("storage trend resets disk forecast after capacity change", () => {
  const gib = 1024 ** 3;
  const metric = "database_physical_bytes_v1";
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: 1000 * gib, hostDiskAvailableBytes: 100 * gib },
    { ...sample("2026-08-02T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: 2000 * gib, hostDiskAvailableBytes: 1000 * gib }
  ], {
    now: "2026-08-02T00:00:00.000Z",
    minimumDiskSamples: 2,
    minimumDiskSpanHours: 0
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.hostDiskTrend.status, "insufficient");
  assert.equal(report.summary.hostDiskTrend.samples, 1);
  assert.equal(report.summary.hostDiskTrend.capacityEpochResetObserved, true);
  assert.ok(report.summary.findings.some((finding) => finding.code === "host_disk_capacity_epoch_reset"));
});

test("storage trend resists one temporary disk-usage dip and cleanup recovery", () => {
  const gib = 1024 ** 3;
  const metric = "database_physical_bytes_v1";
  const total = 1000 * gib;
  const report = analyzeStorageTrend([
    { ...sample("2026-08-01T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: total, hostDiskAvailableBytes: 500 * gib },
    { ...sample("2026-08-02T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: total, hostDiskAvailableBytes: 400 * gib },
    { ...sample("2026-08-03T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: total, hostDiskAvailableBytes: 510 * gib },
    { ...sample("2026-08-04T00:00:00.000Z", 1000), metric, hostDiskSource: "docker", hostDiskTotalBytes: total, hostDiskAvailableBytes: 500 * gib }
  ], {
    now: "2026-08-04T00:00:00.000Z",
    minimumDiskSamples: 3,
    minimumDiskSpanHours: 6
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.hostDiskTrend.status, "ok");
  assert.equal(report.summary.hostDiskTrend.consumptionBytesPerDay, 0);
  assert.equal(report.summary.hostDiskTrend.daysToWarning, null);
});

test("storage trend gates a sustained post-reclaim growth rate", () => {
  const report = analyzeStorageTrend([
    sample("2026-08-01T00:00:00.000Z", 100 * 1024 * 1024),
    sample("2026-08-01T12:00:00.000Z", 200 * 1024 * 1024),
    sample("2026-08-02T00:00:00.000Z", 300 * 1024 * 1024)
  ], {
    now: "2026-08-02T00:00:00.000Z",
    minimumSamples: 3,
    minimumSpanHours: 6,
    warningGrowthBytesPerDay: 150 * 1024 * 1024,
    criticalGrowthBytesPerDay: 500 * 1024 * 1024
  });

  assert.equal(report.status, "attention");
  assert.equal(report.summary.trendStatus, "attention");
  assert.equal(report.summary.growthBytesPerDay, 200 * 1024 * 1024);
  assert.deepEqual(report.summary.findings.map((finding) => finding.code), [
    "storage_growth_rate_attention"
  ]);
});

test("storage trend starts a new evidence epoch after physical reclaim", () => {
  const report = analyzeStorageTrend([
    sample("2026-08-01T00:00:00.000Z", 1024 * 1024 * 1024),
    sample("2026-08-01T12:00:00.000Z", 1200 * 1024 * 1024),
    sample("2026-08-02T00:00:00.000Z", 200 * 1024 * 1024),
    sample("2026-08-02T12:00:00.000Z", 220 * 1024 * 1024)
  ], {
    now: "2026-08-02T12:00:00.000Z",
    minimumSamples: 3,
    minimumSpanHours: 6
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.trendStatus, "insufficient");
  assert.equal(report.summary.reclaimEvents, 1);
  assert.equal(report.summary.epochSamples, 2);
  assert.equal(report.summary.growthBytesPerDay, 0);
  assert.deepEqual(report.summary.findings.map((finding) => finding.code), [
    "storage_trend_evidence_insufficient",
    "storage_physical_reclaim_observed"
  ]);
});

test("storage trend attributes growth, reclaim, and newly observed tables", () => {
  const report = analyzeStorageTrend([
    sample("2026-08-01T00:00:00.000Z", 1000, [
      { table: "table-a", area: "a", rowEstimate: 10, totalBytes: 600 },
      { table: "table-b", area: "b", rowEstimate: 10, totalBytes: 400 }
    ]),
    sample("2026-08-01T12:00:00.000Z", 1100, [
      { table: "table-a", area: "a", rowEstimate: 12, totalBytes: 750 },
      { table: "table-b", area: "b", rowEstimate: 9, totalBytes: 350 }
    ]),
    sample("2026-08-02T00:00:00.000Z", 1200, [
      { table: "table-a", area: "a", rowEstimate: 15, totalBytes: 900 },
      { table: "table-b", area: "b", rowEstimate: 5, totalBytes: 200 },
      { table: "table-c", area: "c", rowEstimate: 1, totalBytes: 100 }
    ])
  ], {
    now: "2026-08-02T00:00:00.000Z",
    minimumSamples: 3,
    minimumSpanHours: 6,
    warningGrowthBytesPerDay: 10_000,
    criticalGrowthBytesPerDay: 20_000,
    contributorLimit: 5
  });

  assert.equal(report.status, "ok");
  assert.equal(report.summary.comparableTables, 2);
  assert.equal(report.summary.topGrowingTables[0].table, "table-a");
  assert.equal(report.summary.topGrowingTables[0].deltaBytes, 300);
  assert.equal(report.summary.topReclaimedTables[0].table, "table-b");
  assert.equal(report.summary.topReclaimedTables[0].reclaimedBytes, 200);
  assert.equal(report.summary.newlyObservedTables[0].table, "table-c");
});

test("storage trend reports stale evidence without inventing growth", () => {
  const report = analyzeStorageTrend([
    sample("2026-08-01T00:00:00.000Z", 100),
    sample("2026-08-01T12:00:00.000Z", 100),
    sample("2026-08-02T00:00:00.000Z", 100)
  ], {
    now: "2026-08-04T00:00:00.000Z",
    maxSampleAgeHours: 24,
    minimumSamples: 3,
    minimumSpanHours: 6
  });
  assert.equal(report.status, "attention");
  assert.equal(report.summary.growthBytesPerDay, 0);
  assert.equal(report.summary.findings[0].code, "storage_trend_sample_stale");
});

test("storage trend rejects a latest snapshot from the future", () => {
  const report = analyzeStorageTrend([
    sample("2026-08-01T00:00:00.000Z", 100),
    sample("2026-08-01T12:00:00.000Z", 100),
    sample("2026-08-02T00:00:00.000Z", 100)
  ], {
    now: "2026-08-01T20:00:00.000Z",
    minimumSamples: 3,
    minimumSpanHours: 6
  });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.samples, 2);
  assert.equal(report.summary.futureSamplesExcluded, 1);
  assert.equal(report.summary.latestCheckedAt, "2026-08-01T12:00:00.000Z");
  assert.equal(report.summary.latestFutureSkewMs, 4 * 60 * 60 * 1000);
  assert.equal(report.summary.clockSkewCompliant, false);
  assert.ok(report.summary.findings.some((finding) => finding.code === "storage_trend_clock_skew_detected"));
});

test("storage trend report loading is bounded and newest-first", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-storage-trend-"));
  try {
    for (const [index, checkedAt] of [
      "2026-08-01T00:00:00.000Z",
      "2026-08-02T00:00:00.000Z",
      "2026-08-03T00:00:00.000Z"
    ].entries()) {
      const name = `${checkedAt.replace(/[:.]/g, "-")}-scale-snapshot.json`;
      await writeFile(join(dir, name), JSON.stringify(snapshot(checkedAt, (index + 1) * 1000)), "utf8");
    }
    const evidence = await readStorageTrendSamples({
      snapshotDirs: [dir],
      sampleLimit: 2,
      maxReportBytes: 1024 * 1024
    });
    assert.equal(evidence.scannedReports, 2);
    assert.deepEqual(evidence.samples.map((item) => item.totalBytes), [2000, 3000]);
    assert.deepEqual(evidence.skipped, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
