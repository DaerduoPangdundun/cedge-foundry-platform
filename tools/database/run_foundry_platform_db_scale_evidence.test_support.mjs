import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { retentionArchiveProbeFamilyIds } from "./run_foundry_platform_db_retention_archive_probe.mjs";

export const sortedRetentionArchiveProbeFamilyIds = [...retentionArchiveProbeFamilyIds].sort();

export const healthyScaleEvidenceProductionSeedSummary = {
  queryPlanProductionSeedSnapshots: 1,
  queryPlanProductionSeedInsertedRows: 2500004,
  queryPlanProductionSeedResidualRowsBeforeCleanup: 2500004,
  queryPlanProductionSeedCleanupResidualRows: 0,
  queryPlanProductionSeedReviewStatus: "ok",
  queryPlanProductionSeedReviewProductionSizedQueries: 21,
  queryPlanProductionSeedReviewRequiredProductionSizedQueries: 1,
  queryPlanProductionSeedReviewCoverageSatisfied: true,
  queryPlanProductionSeedReviewAttentionQueries: 0,
  queryPlanProductionSeedReviewCriticalQueries: 0,
  queryPlanProductionSeedReviewMissingExpectedIndexes: 0,
  queryPlanProductionSeedReviewPlanAttentionQueries: 0
};

export const healthyScaleEvidenceArchiveProbeSummary = {
  archiveProbeFamilies: retentionArchiveProbeFamilyIds.length,
  archiveProbeExpectedFamilies: retentionArchiveProbeFamilyIds.length,
  archiveProbeExpectedRowsPerFamily: 5000,
  archiveProbeExportedRows: retentionArchiveProbeFamilyIds.length * 5000,
  archiveProbeResidualRows: 0,
  archiveProbeFamilyIds: sortedRetentionArchiveProbeFamilyIds,
  archiveProbeMissingFamilyIds: [],
  archiveProbeUnexpectedFamilyIds: [],
  archiveProbeFamilyCoverageSatisfied: true
};

export const healthyScaleEvidencePartitionSummary = {
  partitionParentRebuildFamiliesMax: 0,
  partitionChildPartitionsMax: 0,
  partitionStatementsMax: 0,
  partitionExecutedStatementsMax: 0
};

export const healthyScaleEvidenceWindowSummary = {
  queryPlanOkSnapshots: 36,
  queryPlanAttentionSnapshots: 0,
  queryPlanCriticalSnapshots: 0,
  benchmarkOkSnapshots: 36,
  benchmarkAttentionSnapshots: 0,
  benchmarkCriticalSnapshots: 0
};


export function safeTestTimestamp(timestamp) {
  return timestamp.replace(/[:.]/g, "-");
}

export async function writeQueryPlanChildSeriesProgress(outputDir, startedAt) {
  const seriesDir = join(outputDir, "query-plans", "series");
  await mkdir(seriesDir, { recursive: true });
  const prefix = safeTestTimestamp(startedAt);
  const manifestPath = join(seriesDir, `${prefix}-query-plan-evidence-series-manifest.json`);
  const progressPath = join(seriesDir, `${prefix}-query-plan-evidence-series-progress.jsonl`);
  await writeFile(manifestPath, JSON.stringify({
    startedAt,
    options: {
      iterations: 36,
      intervalMs: 300000
    },
    snapshotCommandPlan: []
  }, null, 2), "utf8");
  await writeFile(progressPath, [
    {
      eventAt: startedAt,
      runStartedAt: startedAt,
      event: "series_started",
      iterations: 36
    },
    {
      eventAt: "2026-06-20T02:05:01.000Z",
      runStartedAt: startedAt,
      event: "snapshot_started",
      iteration: 1
    },
    {
      eventAt: "2026-06-20T02:05:02.000Z",
      runStartedAt: startedAt,
      event: "snapshot_completed",
      iteration: 1,
      snapshot: {
        iteration: 1,
        status: "ok",
        statusCheckedQueries: 37,
        statusAttentionQueries: 0
      }
    },
    {
      eventAt: "2026-06-20T02:10:00.000Z",
      runStartedAt: startedAt,
      event: "snapshot_started",
      iteration: 2
    }
  ].map((row) => JSON.stringify(row)).join("\n") + "\n", "utf8");
}
