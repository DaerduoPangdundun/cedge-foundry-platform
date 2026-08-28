import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPostgresStorageSummary,
  skippedHostStorageSummary
} from "./check_foundry_platform_db_storage_summary.mjs";

test("storage summary keeps database, WAL, host disk, and I/O boundaries distinct", () => {
  const summary = buildPostgresStorageSummary({
    databaseStatus: "attention",
    tableSummary: { status: "ok", totalBytes: 100 },
    footprint: {
      metric: "database_physical_bytes_v1",
      databaseBytes: 200,
      userRelationBytes: 150,
      databaseOverheadBytes: 50,
      userRelationCoverageRatio: 0.75,
      userRelations: 2,
      capturedRelations: 2,
      capturedRelationBytes: 150,
      uncapturedUserRelationBytes: 0,
      relationsTruncated: false,
      tempFiles: 0,
      tempBytes: 0
    },
    walStorage: {
      status: "ok",
      summary: {
        durabilityStatus: "ok",
        durabilityReasons: [],
        fsync: "on",
        fullPageWrites: "on",
        synchronousCommit: "on",
        dataChecksums: "on",
        walLevel: "replica",
        walCompression: "off",
        walEfficiencyStatus: "attention",
        walEfficiencyReasons: ["wal_compression_disabled"],
        pitrCapable: false,
        configurationStatus: "ok",
        configurationReasons: [],
        walDirectoryStatus: "ok",
        walDirectoryAvailable: true,
        walDirectoryBytes: 1000,
        replicationSlots: 0,
        replicationSlotRetainedBytes: 0,
        walArchiverStatus: "ok",
        walArchiverUnresolvedFailure: false,
        tablespaces: 2,
        clusterTablespaceBytes: 300,
        tablespaceFreeBytesAvailable: false
      }
    },
    hostStorage: {
      status: "ok",
      summary: {
        clockStatus: "ok",
        clockAvailable: true,
        clockReasons: [],
        serverClock: "2026-08-10T05:00:00.000Z",
        hostObservedAt: "2026-08-10T05:00:00.000Z",
        serverClockDriftMs: 0,
        serverClockAbsoluteDriftMs: 0,
        diskStatus: "ok",
        diskAvailable: true,
        diskSource: "docker",
        diskTotalBytes: 10_000,
        diskAvailableBytes: 4000,
        diskAvailableRatio: 0.4,
        inodeAvailableRatio: 0.9,
        backingDiskStatus: "ok",
        backingDiskAvailable: true,
        backingDiskSource: "docker-backing-volume",
        backingDiskTotalBytes: 20_000,
        backingDiskAvailableBytes: 5000,
        backingDiskAvailableRatio: 0.25,
        dockerStorageStatus: "attention",
        dockerStorageAvailable: true,
        dockerStorageReasons: ["external_dangling_volume_pressure"],
        dockerImageBytes: 100,
        dockerReclaimableImageBytes: 40,
        dockerVolumeBytes: 200,
        dockerReclaimableVolumeBytes: 150,
        dockerBuildCacheBytes: 50,
        dockerReclaimableBuildCacheBytes: 20,
        dockerDanglingVolumeCount: 2,
        dockerDanglingVolumeBytes: 150,
        dockerExternalDanglingVolumeCount: 1,
        dockerExternalDanglingVolumeBytes: 120,
        dockerFoundryVolumeCount: 2,
        dockerFoundryActiveVolumeCount: 1,
        dockerFoundryDanglingVolumeCount: 1,
        dockerFoundryDanglingVolumeBytes: 30,
        dockerKnownTestDanglingVolumeCount: 0,
        ioStatus: "ok",
        pgStatIoAvailable: true,
        ioTimingAvailable: true,
        ioReads: 100,
        ioReadBytes: 1000,
        ioReadTimeMs: 10,
        ioAverageReadMs: 0.1,
        ioWrites: 50,
        ioWriteBytes: 500,
        ioWriteTimeMs: 10,
        ioAverageWriteMs: 0.2,
        ioFsyncs: 10,
        ioFsyncTimeMs: 10,
        ioAverageFsyncMs: 1
      }
    },
    objectIndexDeltaHealth: {
      status: "ok",
      chainMismatchNamespaces: 0,
      latestTotalMismatchNamespaces: 0,
      danglingObjectLocators: 0,
      danglingProviderLocators: 0,
      danglingLinkLocators: 0,
      danglingSnapshotObjectReferences: 0,
      referenceCoverageMismatchNamespaces: 0
    },
    compaction: { candidateCount: 0 },
    mirrorChurn: { attentionSchedules: 0 },
    tempIo: {
      status: "ok",
      effectiveStatus: "ok",
      summary: {
        available: true,
        observationAgeHours: 24,
        databaseTempBytesPerHour: 123,
        statementTempWrittenBytes: 8192,
        statementStatsStartedAt: "2026-08-09T00:00:00.000Z",
        statementTempWrittenBytesPerHour: 341,
        statementAttributionAvailable: true,
        statementAttributionWindowSkewMs: 0,
        statementAttributedRatio: 0.5,
        contributorCount: 1,
        attentionStatements: 0,
        criticalStatements: 0
      },
      statements: [{ relation: "platform_dataset_kernel_primitives" }]
    }
  });

  assert.equal(summary.databaseBytes, 200);
  assert.equal(summary.databaseStatus, "attention");
  assert.equal(summary.durabilityStatus, "ok");
  assert.equal(summary.walEfficiencyStatus, "attention");
  assert.deepEqual(summary.walEfficiencyReasons, ["wal_compression_disabled"]);
  assert.equal(summary.fsync, "on");
  assert.equal(summary.pitrCapable, false);
  assert.equal(summary.walDirectoryBytes, 1000);
  assert.equal(summary.clusterTablespaceBytes, 300);
  assert.equal(summary.tablespaceFreeBytesAvailable, false);
  assert.equal(summary.hostDiskAvailableBytes, 4000);
  assert.equal(summary.hostDiskEvidenceSkipped, false);
  assert.equal(summary.hostClockStatus, "ok");
  assert.equal(summary.serverClockAbsoluteDriftMs, 0);
  assert.equal(summary.tempStatementStatsStartedAt, "2026-08-09T00:00:00.000Z");
  assert.equal(summary.tempStatementAttributionAvailable, true);
  assert.equal(summary.tempStatementAttributionWindowSkewMs, 0);
  assert.equal(summary.hostDiskSource, "docker");
  assert.equal(summary.hostBackingDiskAvailableBytes, 5000);
  assert.equal(summary.dockerStorageStatus, "attention");
  assert.equal(summary.dockerExternalDanglingVolumeBytes, 120);
  assert.equal(summary.dockerFoundryActiveVolumeCount, 1);
  assert.equal(summary.ioAverageFsyncMs, 1);
  assert.equal(summary.ioFsyncTimeMs, 10);
  assert.equal(summary.tempIoEffectiveStatus, "ok");
  assert.equal(summary.tempDatabaseWrittenBytesPerHour, 123);
  assert.equal(summary.tempStatementWrittenBytesPerHour, 341);
  assert.equal(summary.tempIoTopRelation, "platform_dataset_kernel_primitives");
});

test("skipped host summary never invents disk or I/O evidence", () => {
  const skipped = skippedHostStorageSummary();
  assert.equal(skipped.status, "skipped");
  assert.equal(skipped.summary.diskAvailable, false);
  assert.equal(skipped.summary.clockAvailable, false);
  assert.equal(skipped.summary.pgStatIoAvailable, false);
});
